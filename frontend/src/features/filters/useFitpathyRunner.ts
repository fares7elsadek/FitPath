import { useQueryClient } from "@tanstack/react-query";
import {
  createContext,
  createElement,
  useCallback,
  useContext,
  useEffect,
  useSyncExternalStore,
  type ReactNode,
} from "react";
import { toast } from "sonner";

import { useAIStatusQuery, useTriggerAIEvaluateMutation } from "@/api/queries/filters";
import { jobKeys } from "@/api/queries/jobs";
import type { AIStatus } from "@/api/types";
import { toUiError } from "@/lib/errors";

const ACTIVE_POLL_MS = 3_000;
const IDLE_POLL_MS = 30_000;
const STALL_TIMEOUT_MS = 90_000;

interface ActiveRunState {
  initialPending: number;
  lastPending: number;
  startedAtMs: number;
  lastActivityAtMs: number;
  observedServerRunning: boolean;
  /** True when user clicked Run directly (so we wait briefly for worker pickup even if is_running starts false). */
  triggeredLocally: boolean;
}

let activeRun: ActiveRunState | null = null;
const listeners = new Set<() => void>();

function emitChange() {
  for (const listener of listeners) {
    listener();
  }
}

function setActiveRun(next: ActiveRunState | null) {
  activeRun = next;
  emitChange();
}

/** Reset global runner state (used by tests between runs). */
export function resetFitpathyRunnerStore(): void {
  activeRun = null;
  emitChange();
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

function getSnapshot(): ActiveRunState | null {
  return activeRun;
}

export type FitpathyRunPhase =
  | "offline"
  | "running"
  | "paused_rate_limit"
  | "paused_quota"
  | "paused_error"
  | "pending"
  | "synced";

export interface FitpathyRunnerState {
  aiStatus: AIStatus | undefined;
  isLoading: boolean;
  agentName: string;
  phase: FitpathyRunPhase;
  isRunning: boolean;
  isTriggering: boolean;
  pendingJobs: number;
  initialPending: number;
  evaluatedInRun: number;
  progressPct: number | null;
  quotaPct: number;
  quotaReached: boolean;
  statusMessage: string | null;
  runFitpathy: () => Promise<void>;
}

/**
 * Shared live Fitpathy AI runner hook.
 *
 * Mirrors SourceDetailPage's real-time scan polling pattern:
 * - Auto-attaches whenever backend reports `aiStatus.is_running === true`
 * - Enters running state immediately upon trigger and polls `/api/v1/filters/ai-status` every 3s
 * - Invalidates jobs & stats live as each batch commits and `pending_jobs` decreases
 * - Surfaces real pause/error reasons (rate limit, daily quota, worker error) instead of hanging
 */
const FitpathyRunnerContext = createContext<FitpathyRunnerState | null>(null);

function useFitpathyRunnerController(options?: {
  emitToasts?: boolean;
}): FitpathyRunnerState {
  const emitToasts = options?.emitToasts ?? false;
  const queryClient = useQueryClient();
  const run = useSyncExternalStore(subscribe, getSnapshot, getSnapshot);

  const shouldPollFast = run !== null;
  const statusQuery = useAIStatusQuery({
    refetchInterval: shouldPollFast ? ACTIVE_POLL_MS : IDLE_POLL_MS,
  });
  const triggerMutation = useTriggerAIEvaluateMutation();

  const aiStatus = statusQuery.data;
  const agentName = aiStatus?.agent_name || "Fitpathy";
  const pendingJobs = aiStatus?.pending_jobs ?? 0;
  const serverRunning = Boolean(aiStatus?.is_running);

  // Sync live backend updates into the shared runner state
  useEffect(() => {
    if (!aiStatus || !aiStatus.enabled) {
      if (run !== null) setActiveRun(null);
      return;
    }

    const now = Date.now();

    // 1. Auto-attach if worker is already running when the user opens/reloads the app
    if (run === null) {
      if (serverRunning && pendingJobs > 0) {
        setActiveRun({
          initialPending: pendingJobs,
          lastPending: pendingJobs,
          startedAtMs: now,
          lastActivityAtMs: now,
          observedServerRunning: true,
          triggeredLocally: false,
        });
      }
      return;
    }

    // 2. Track real progress as batches commit on the backend
    if (pendingJobs < run.lastPending) {
      void queryClient.invalidateQueries({ queryKey: jobKeys.stats() });
      void queryClient.invalidateQueries({ queryKey: jobKeys.lists() });

      if (pendingJobs === 0) {
        const totalEvaluated = Math.max(1, run.initialPending);
        setActiveRun(null);
        void queryClient.invalidateQueries({ queryKey: jobKeys.all });
        if (emitToasts) {
          toast.success(
            `${agentName} finished evaluating ${totalEvaluated} job${totalEvaluated === 1 ? "" : "s"}`,
          );
        }
        return;
      }

      setActiveRun({
        ...run,
        lastPending: pendingJobs,
        lastActivityAtMs: now,
        observedServerRunning: run.observedServerRunning || serverRunning,
      });
      return;
    }

    // 3. Pending reached 0 without an intermediate tick
    if (pendingJobs === 0) {
      const totalEvaluated = run.initialPending;
      setActiveRun(null);
      void queryClient.invalidateQueries({ queryKey: jobKeys.all });
      if (emitToasts) {
        toast.success(
          totalEvaluated > 0
            ? `${agentName} finished evaluating ${totalEvaluated} job${totalEvaluated === 1 ? "" : "s"}`
            : `${agentName} is up to date`,
        );
      }
      return;
    }

    // 4. Mark when we first observe the server worker actively running
    if (serverRunning && !run.observedServerRunning) {
      setActiveRun({
        ...run,
        observedServerRunning: true,
        lastActivityAtMs: now,
      });
      return;
    }

    // 5. Server finished the run while jobs still remain (e.g. rate-limited or daily quota hit)
    if (!serverRunning && run.observedServerRunning) {
      const evaluatedCount = Math.max(0, run.initialPending - pendingJobs);
      setActiveRun(null);
      void queryClient.invalidateQueries({ queryKey: jobKeys.all });
      if (emitToasts) {
        if (aiStatus.last_batch_status === "rate_limited") {
          toast.warning(
            `${agentName} paused due to rate limit — ${pendingJobs} job${pendingJobs === 1 ? "" : "s"} remaining`,
          );
        } else if (
          aiStatus.daily_batch_limit > 0 &&
          aiStatus.batches_used_today >= aiStatus.daily_batch_limit
        ) {
          toast.warning(
            `${agentName} reached daily batch quota (${aiStatus.batches_used_today}/${aiStatus.daily_batch_limit})`,
          );
        } else if (aiStatus.last_batch_status === "failed") {
          toast.error(
            `${agentName} batch failed${aiStatus.last_batch_error ? `: ${aiStatus.last_batch_error}` : ""}`,
          );
        } else if (evaluatedCount > 0) {
          toast.info(
            `${agentName} evaluated ${evaluatedCount} job${evaluatedCount === 1 ? "" : "s"} (${pendingJobs} remaining)`,
          );
        }
      }
    }
  }, [aiStatus, agentName, pendingJobs, serverRunning, run, queryClient, emitToasts]);

  // Safety stall guard so local running state never spins indefinitely if the worker is offline
  useEffect(() => {
    if (run === null) return;
    const elapsed = Date.now() - run.lastActivityAtMs;
    const remainingMs = Math.max(0, STALL_TIMEOUT_MS - elapsed);

    const timer = window.setTimeout(() => {
      const latest = getSnapshot();
      if (!latest) return;
      // Only time out if the backend isn't actively reporting is_running
      if (!serverRunning) {
        setActiveRun(null);
        if (emitToasts) {
          toast.warning(
            `${agentName} is waiting on the background worker (${latest.lastPending} still pending).`,
          );
        }
      }
    }, remainingMs);

    return () => window.clearTimeout(timer);
  }, [run, serverRunning, agentName, emitToasts]);

  const runFitpathy = useCallback(async () => {
    if (!aiStatus?.enabled) return;
    const baseline = aiStatus.pending_jobs;
    if (baseline === 0) {
      toast.info(`All eligible jobs have already been evaluated by ${agentName}.`);
      return;
    }

    try {
      const res = await triggerMutation.mutateAsync();
      if (res.enqueued) {
        const now = Date.now();
        setActiveRun({
          initialPending: baseline,
          lastPending: baseline,
          startedAtMs: now,
          lastActivityAtMs: now,
          observedServerRunning: false,
          triggeredLocally: true,
        });
        toast.success(
          `${agentName} started — evaluating ${baseline} job${baseline === 1 ? "" : "s"}…`,
        );
      } else {
        toast.info(res.message);
      }
    } catch (err) {
      toast.error(toUiError(err).message);
    }
  }, [aiStatus, agentName, triggerMutation]);

  const isRunning = Boolean(aiStatus?.enabled) && (serverRunning || run !== null);
  const quotaReached = Boolean(
    aiStatus &&
      aiStatus.enabled &&
      ((typeof aiStatus.available_models_count === "number" &&
        aiStatus.available_models_count === 0) ||
        (aiStatus.daily_batch_limit > 0 &&
          aiStatus.batches_used_today >= aiStatus.daily_batch_limit)),
  );
  const quotaPct =
    aiStatus && aiStatus.daily_batch_limit > 0
      ? Math.min(100, Math.round((aiStatus.batches_used_today / aiStatus.daily_batch_limit) * 100))
      : 0;

  const initialPending = run ? Math.max(run.initialPending, pendingJobs) : pendingJobs;
  const evaluatedInRun = run ? Math.max(0, initialPending - pendingJobs) : 0;
  const progressPct =
    run && initialPending > 0
      ? Math.min(100, Math.round((evaluatedInRun / initialPending) * 100))
      : null;

  let phase: FitpathyRunPhase = "synced";
  let statusMessage: string | null = null;

  if (!aiStatus?.enabled) {
    phase = "offline";
  } else if (isRunning) {
    phase = "running";
    statusMessage =
      evaluatedInRun > 0
        ? `Evaluated ${evaluatedInRun} of ${initialPending} · ${pendingJobs} left`
        : `Evaluating ${pendingJobs} queued job${pendingJobs === 1 ? "" : "s"} in batches of ${aiStatus.batch_size}…`;
  } else if (pendingJobs > 0 && quotaReached) {
    phase = "paused_quota";
    statusMessage = `Daily batch limit reached (${aiStatus.batches_used_today}/${aiStatus.daily_batch_limit}) · ${pendingJobs} pending`;
  } else if (pendingJobs > 0 && aiStatus.last_batch_status === "rate_limited") {
    phase = "paused_rate_limit";
    statusMessage = `Paused on rate limit · ${pendingJobs} pending — retry in a moment`;
  } else if (pendingJobs > 0 && aiStatus.last_batch_status === "failed") {
    phase = "paused_error";
    statusMessage = aiStatus.last_batch_error
      ? `Last batch error: ${aiStatus.last_batch_error}`
      : `Last batch failed · ${pendingJobs} pending`;
  } else if (pendingJobs > 0) {
    phase = "pending";
    statusMessage = `${pendingJobs} job${pendingJobs === 1 ? "" : "s"} awaiting evaluation`;
  } else {
    phase = "synced";
    statusMessage = "All eligible jobs evaluated";
  }

  return {
    aiStatus,
    isLoading: statusQuery.isLoading,
    agentName,
    phase,
    isRunning,
    isTriggering: triggerMutation.isPending,
    pendingJobs,
    initialPending,
    evaluatedInRun,
    progressPct,
    quotaPct,
    quotaReached,
    statusMessage,
    runFitpathy,
  };
}

/**
 * Mounts a single Fitpathy runner controller for the whole authenticated shell,
 * eliminating duplicate poll effects, timers, and double query invalidations.
 */
export function FitpathyRunnerProvider({ children }: { children: ReactNode }) {
  const runner = useFitpathyRunnerController({ emitToasts: true });
  return createElement(FitpathyRunnerContext.Provider, { value: runner }, children);
}

/**
 * Reads the shared Fitpathy runner from `FitpathyRunnerProvider` when inside `AppShell`,
 * or falls back to a standalone controller when a page is rendered in isolation.
 */
export function useFitpathyRunner(options?: { emitToasts?: boolean }): FitpathyRunnerState {
  const shared = useContext(FitpathyRunnerContext);
  // Hook call order stays deterministic per mount site (either always inside AppShell or always standalone)
  if (shared) {
    return shared;
  }
  // eslint-disable-next-line react-hooks/rules-of-hooks
  return useFitpathyRunnerController(options);
}
