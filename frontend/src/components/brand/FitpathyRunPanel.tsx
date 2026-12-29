import {
  AlertTriangle,
  CheckCircle2,
  Clock,
  Loader2,
  PauseCircle,
  Play,
  RotateCw,
} from "lucide-react";

import { FitpathyAvatar } from "@/components/brand/FitpathyAvatar";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import type { FitpathyRunnerState } from "@/features/filters/useFitpathyRunner";
import { cn } from "@/lib/utils";

export function FitpathyStatusBadge({ runner }: { runner: FitpathyRunnerState }) {
  switch (runner.phase) {
    case "running":
      return (
        <Badge variant="fitpathy">
          <Loader2 className="h-3 w-3 animate-spin" strokeWidth={1.5} />
          Running
        </Badge>
      );
    case "paused_rate_limit":
      return (
        <Badge variant="warning">
          <PauseCircle className="h-3 w-3" strokeWidth={1.5} />
          Rate limited
        </Badge>
      );
    case "paused_quota":
      return (
        <Badge variant="warning">
          <PauseCircle className="h-3 w-3" strokeWidth={1.5} />
          Daily cap
        </Badge>
      );
    case "paused_error":
      return (
        <Badge variant="danger">
          <AlertTriangle className="h-3 w-3" strokeWidth={1.5} />
          Paused
        </Badge>
      );
    case "pending":
      return (
        <Badge variant="fitpathy">
          <Clock className="h-3 w-3" strokeWidth={1.5} />
          {runner.pendingJobs} queued
        </Badge>
      );
    case "synced":
      return (
        <Badge variant="success">
          <CheckCircle2 className="h-3 w-3" strokeWidth={1.5} />
          Up to date
        </Badge>
      );
    case "offline":
      return <Badge variant="muted">Inactive</Badge>;
  }
}

export function FitpathyRunButton({
  runner,
  className,
}: {
  runner: FitpathyRunnerState;
  className?: string;
}) {
  const { aiStatus, agentName, isRunning, isTriggering, pendingJobs, quotaReached, runFitpathy } =
    runner;
  if (!aiStatus?.enabled) return null;

  const busy = isRunning || isTriggering;
  const disabled = busy || pendingJobs === 0 || quotaReached;

  let label = `${agentName} up to date`;
  if (busy) {
    label =
      pendingJobs > 0
        ? `Running ${agentName}… (${pendingJobs} left)`
        : `Running ${agentName}…`;
  } else if (quotaReached && pendingJobs > 0) {
    label = `Daily cap (${aiStatus.batches_used_today}/${aiStatus.daily_batch_limit})`;
  } else if (pendingJobs > 0) {
    label = `Run ${agentName} (${pendingJobs})`;
  }

  return (
    <Button
      type="button"
      variant={busy || (pendingJobs > 0 && !quotaReached) ? "agent" : "outline"}
      size="sm"
      disabled={disabled}
      onClick={() => void runFitpathy()}
      className={className}
      title={
        runner.statusMessage ??
        `${agentName} (${aiStatus.batches_used_today}/${aiStatus.daily_batch_limit} batches today)`
      }
    >
      {busy ? (
        <Loader2 className="h-3.5 w-3.5 animate-spin" strokeWidth={1.5} />
      ) : pendingJobs > 0 && !quotaReached ? (
        <FitpathyAvatar size="xs" state="active" />
      ) : (
        <CheckCircle2 className="h-3.5 w-3.5 text-status-success" strokeWidth={1.5} />
      )}
      <span>{label}</span>
    </Button>
  );
}

/**
 * Live Fitpathy execution strip — appears automatically while draining
 * the evaluation queue or paused on rate limit / quota / error.
 */
export function FitpathyLiveBanner({
  runner,
  className,
}: {
  runner: FitpathyRunnerState;
  className?: string;
}) {
  const {
    aiStatus,
    agentName,
    phase,
    isRunning,
    pendingJobs,
    evaluatedInRun,
    initialPending,
    progressPct,
    runFitpathy,
  } = runner;

  if (!aiStatus?.enabled) return null;
  const showBanner =
    phase === "running" ||
    phase === "paused_rate_limit" ||
    phase === "paused_quota" ||
    phase === "paused_error";

  if (!showBanner) return null;

  const isWarning = phase === "paused_rate_limit" || phase === "paused_quota";
  const isDanger = phase === "paused_error";

  return (
    <div
      role="status"
      aria-live="polite"
      className={cn(
        "rounded-[14px] border bg-card p-4 transition-colors duration-150",
        isRunning && "border-agent-border",
        isWarning && "border-status-warning-border",
        isDanger && "border-status-danger-border",
        className,
      )}
    >
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex min-w-0 items-start gap-3">
          <FitpathyAvatar
            size="sm"
            state={isRunning ? "thinking" : isWarning || isDanger ? "idle" : "active"}
            className="mt-0.5"
          />
          <div className="min-w-0 space-y-1">
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-sm font-medium text-foreground">
                {agentName} AI Evaluation
              </span>
              <FitpathyStatusBadge runner={runner} />
              {aiStatus.model_id ? (
                <span className="rounded-[5px] border border-border bg-surface-subtle px-1.5 py-0.5 font-mono text-xs text-muted-foreground">
                  {aiStatus.model_id}
                </span>
              ) : null}
            </div>
            <p className="text-xs leading-5 text-muted-foreground break-words">
              {runner.statusMessage}
            </p>
          </div>
        </div>

        <div className="flex shrink-0 items-center gap-2">
          {isRunning ? (
            <span className="font-mono text-xs font-medium tabular-nums text-agent">
              {evaluatedInRun > 0 && initialPending > 0
                ? `${evaluatedInRun}/${initialPending}`
                : `${pendingJobs} left`}
            </span>
          ) : phase === "paused_rate_limit" || phase === "paused_error" ? (
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => void runFitpathy()}
            >
              {phase === "paused_error" ? (
                <RotateCw className="h-3.5 w-3.5" strokeWidth={1.5} />
              ) : (
                <Play className="h-3.5 w-3.5" strokeWidth={1.5} />
              )}
              Resume ({pendingJobs})
            </Button>
          ) : null}
        </div>
      </div>

      {isRunning ? (
        <div className="mt-3 space-y-1.5 border-t border-border pt-3">
          <div
            className="h-1.5 w-full overflow-hidden rounded-full bg-surface-subtle"
            role="progressbar"
            aria-label={`${agentName} evaluation progress`}
            aria-valuenow={progressPct ?? 0}
            aria-valuemin={0}
            aria-valuemax={100}
          >
            <div
              className="h-full w-full bg-agent transition-transform duration-300 origin-left"
              style={{
                transform: `scaleX(${(progressPct && progressPct > 0 ? Math.max(6, progressPct) : 16) / 100})`,
              }}
            />
          </div>
          <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-muted-foreground">
            <span>Polling every 3s · new matches appear as batches commit</span>
            <span className="font-mono tabular-nums">
              Quota: {aiStatus.batches_used_today}/{aiStatus.daily_batch_limit} batches
            </span>
          </div>
        </div>
      ) : null}
    </div>
  );
}
