import { useQueryClient } from "@tanstack/react-query";
import { AlertTriangle, ExternalLink, Loader2, Pencil, Play, Trash2 } from "lucide-react";
import { useEffect, useMemo, useRef, useState, type FormEvent } from "react";
import { Link, useLocation, useNavigate, useParams } from "react-router-dom";
import {
  CartesianGrid,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { toast } from "sonner";

import { useCompanyQuery } from "@/api/queries/companies";
import {
  sourceKeys,
  useDeleteSourceMutation,
  useSourceQuery,
  useSourceRunsQuery,
  useTriggerScanMutation,
  useUpdateSourceMutation,
} from "@/api/queries/sources";
import type { PageScanRun } from "@/api/types";
import { CompanyLogo } from "@/components/common/CompanyLogo";
import { ConfirmDialog } from "@/components/common/ConfirmDialog";
import { EmptyState } from "@/components/common/EmptyState";
import { PageHeader } from "@/components/common/PageHeader";
import { PaginationBar } from "@/components/common/PaginationBar";
import { StatCard } from "@/components/common/StatCard";
import {
  ProviderBadge,
  ScanStatusBadge,
  SourceHealthBadge,
} from "@/components/common/StatusBadges";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Skeleton } from "@/components/ui/skeleton";
import { Switch } from "@/components/ui/switch";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { toUiError } from "@/lib/errors";
import {
  formatAbsoluteTime,
  formatCompactRelativeTime,
  formatDurationMs,
  formatInterval,
} from "@/lib/format";
import { useIsMobile } from "@/lib/use-media-query";

const POLL_INTERVAL_MS = 3_000;
const POLL_TIMEOUT_MS = 120_000;
const RUNS_PAGE_SIZE = 15;

interface ScanPollState {
  startedAtMs: number;
  baselineRunId: string | null;
  baselineWasRunning: boolean;
}

export function SourceDetailPage() {
  const { sourceId } = useParams<{ sourceId: string }>();
  const navigate = useNavigate();
  const location = useLocation();
  const isMobile = useIsMobile();
  const queryClient = useQueryClient();

  const initialScanTriggered = Boolean(
    (location.state as { scanTriggered?: boolean } | null)?.scanTriggered,
  );

  const [runsPage, setRunsPage] = useState(1);
  const [pollState, setPollState] = useState<ScanPollState | null>(() =>
    initialScanTriggered
      ? { startedAtMs: Date.now(), baselineRunId: null, baselineWasRunning: false }
      : null,
  );
  const [selectedRunId, setSelectedRunId] = useState<string | null>(null);
  const [editOpen, setEditOpen] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const timedOutRunIdRef = useRef<string | null>(null);

  const isPolling = pollState !== null;

  const sourceQuery = useSourceQuery(sourceId, {
    refetchInterval: isPolling ? POLL_INTERVAL_MS : false,
  });
  const runsQuery = useSourceRunsQuery(
    sourceId,
    { page: runsPage, size: RUNS_PAGE_SIZE },
    { refetchInterval: isPolling ? POLL_INTERVAL_MS : false },
  );
  const companyQuery = useCompanyQuery(sourceQuery.data?.company_id ?? undefined);

  const triggerScan = useTriggerScanMutation();
  // Isolated mutations so toggling enabled doesn't affect Edit dialog submission
  const toggleEnabledMutation = useUpdateSourceMutation();
  const editSourceMutation = useUpdateSourceMutation();
  const deleteSource = useDeleteSourceMutation();

  const prevSourceIdRef = useRef(sourceId);
  useEffect(() => {
    if (prevSourceIdRef.current !== sourceId) {
      prevSourceIdRef.current = sourceId;
      setRunsPage(1);
      setSelectedRunId(null);
      timedOutRunIdRef.current = null;
      const triggered = Boolean(
        (location.state as { scanTriggered?: boolean } | null)?.scanTriggered,
      );
      setPollState(
        triggered
          ? { startedAtMs: Date.now(), baselineRunId: null, baselineWasRunning: false }
          : null,
      );
    }
  }, [sourceId, location.state]);

  const [editName, setEditName] = useState("");
  const [editInterval, setEditInterval] = useState("360");
  const [editCareersUrl, setEditCareersUrl] = useState("");
  const [editEnabled, setEditEnabled] = useState(true);

  useEffect(() => {
    if (sourceQuery.data && editOpen) {
      setEditName(sourceQuery.data.display_name);
      setEditInterval(String(sourceQuery.data.scan_interval_minutes));
      setEditCareersUrl(sourceQuery.data.careers_url ?? "");
      setEditEnabled(sourceQuery.data.enabled);
    }
  }, [sourceQuery.data, editOpen]);

  useEffect(() => {
    if (runsPage !== 1 || runsQuery.isPlaceholderData) return;

    const latestRun = runsQuery.data?.items[0];
    if (!latestRun) return;

    if (pollState === null) {
      if (latestRun.status === "running" && latestRun.id !== timedOutRunIdRef.current) {
        setPollState({
          startedAtMs: Date.now(),
          baselineRunId: latestRun.id,
          baselineWasRunning: true,
        });
      }
      return;
    }

    const isNewRun = latestRun.id !== pollState.baselineRunId;
    const isFinished = latestRun.status !== "running";

    if (isFinished && (isNewRun || pollState.baselineWasRunning)) {
      setPollState(null);
      timedOutRunIdRef.current = null;
      if (sourceId) {
        void queryClient.invalidateQueries({ queryKey: sourceKeys.detail(sourceId) });
        void queryClient.invalidateQueries({ queryKey: sourceKeys.lists() });
      }
      if (latestRun.status === "succeeded") {
        toast.success(`Scan finished: ${latestRun.postings_seen} postings observed`);
      } else if (latestRun.status === "anomalous") {
        toast.warning("Scan flagged as anomalous drop");
      } else {
        toast.error(`Scan failed: ${latestRun.error_type ?? "Error"}`);
      }
    }
  }, [pollState, runsPage, runsQuery.data, runsQuery.isPlaceholderData, sourceId, queryClient]);

  useEffect(() => {
    if (pollState === null) return;

    const remaining = POLL_TIMEOUT_MS - (Date.now() - pollState.startedAtMs);
    if (remaining <= 0) {
      const latestRun = runsPage === 1 ? runsQuery.data?.items[0] : undefined;
      if (latestRun?.status === "running") {
        timedOutRunIdRef.current = latestRun.id;
      }
      setPollState(null);
      return;
    }

    const timer = window.setTimeout(() => {
      const latestRun = runsPage === 1 ? runsQuery.data?.items[0] : undefined;
      if (latestRun?.status === "running") {
        timedOutRunIdRef.current = latestRun.id;
      }
      setPollState(null);
    }, remaining);
    return () => window.clearTimeout(timer);
  }, [pollState, runsPage, runsQuery.data]);

  const chartData = useMemo(() => {
    const items = runsQuery.data?.items ?? [];
    return [...items].reverse().map((run) => ({
      time: formatAbsoluteTime(run.started_at).slice(0, 12),
      postings: run.postings_seen,
      status: run.status,
    }));
  }, [runsQuery.data]);

  if (sourceQuery.isLoading) {
    return (
      <div className="space-y-4">
        <Skeleton className="h-10 w-72" />
        <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
          <Skeleton className="h-24" />
          <Skeleton className="h-24" />
          <Skeleton className="h-24" />
          <Skeleton className="h-24" />
        </div>
        <Skeleton className="h-64 w-full" />
      </div>
    );
  }

  if (sourceQuery.isError || !sourceQuery.data) {
    return (
      <EmptyState
        title="Job source not found"
        description="This job source may have been deleted."
        action={
          <Button asChild variant="outline" size="sm">
            <Link to="/sources">Back to sources</Link>
          </Button>
        }
      />
    );
  }

  const source = sourceQuery.data;
  const runs = runsQuery.data?.items ?? [];
  const selectedRun = selectedRunId ? (runs.find((r) => r.id === selectedRunId) ?? null) : null;

  async function handleScanNow() {
    if (triggerScan.isPending || isPolling) return;
    const pageOneRuns =
      runsPage === 1 && !runsQuery.isPlaceholderData
        ? runsQuery.data
        : queryClient.getQueryData<PageScanRun>(
            sourceKeys.runs(source.id, { page: 1, size: RUNS_PAGE_SIZE }),
          );
    const baselineRun = pageOneRuns?.items[0] ?? null;

    try {
      const res = await triggerScan.mutateAsync(source.id);
      timedOutRunIdRef.current = null;
      setRunsPage(1);
      setPollState({
        startedAtMs: Date.now(),
        baselineRunId: baselineRun?.id ?? null,
        baselineWasRunning: baselineRun?.status === "running",
      });
      if (res.enqueued) {
        toast.success("Scan queued — watching for worker completion…");
      } else {
        toast.info("Scan already queued — watching for completion…");
      }
    } catch (err) {
      toast.error(toUiError(err).message);
    }
  }

  async function handleToggleEnabled(nextEnabled: boolean) {
    if (toggleEnabledMutation.isPending) return;
    try {
      await toggleEnabledMutation.mutateAsync({
        sourceId: source.id,
        body: { enabled: nextEnabled },
      });
      toast.success(nextEnabled ? "Source enabled and failure counter reset" : "Source disabled");
    } catch (err) {
      toast.error(toUiError(err).message);
    }
  }

  async function handleSaveEdit(event: FormEvent) {
    event.preventDefault();
    if (editSourceMutation.isPending) return;
    const interval = Number.parseInt(editInterval, 10);
    if (Number.isNaN(interval) || interval < 15 || interval > 10080) {
      toast.error("Interval must be between 15 and 10,080 minutes");
      return;
    }
    try {
      await editSourceMutation.mutateAsync({
        sourceId: source.id,
        body: {
          display_name: editName.trim(),
          scan_interval_minutes: interval,
          careers_url: editCareersUrl.trim() || null,
          enabled: editEnabled,
        },
      });
      toast.success("Source updated");
      setEditOpen(false);
    } catch (err) {
      toast.error(toUiError(err).message);
    }
  }

  async function handleDelete() {
    if (deleteSource.isPending) return;
    try {
      await deleteSource.mutateAsync(source.id);
      toast.success(`Deleted ${source.display_name}`);
      navigate("/sources", { replace: true });
    } catch (err) {
      toast.error(toUiError(err).message);
    }
  }

  return (
    <div className="space-y-6">
      <PageHeader
        backTo="/sources"
        backLabel="Job Sources"
        trailingBreadcrumb={
          companyQuery.data ? (
            <Link
              to={`/companies/${companyQuery.data.id}`}
              className="inline-flex items-center gap-2 font-medium hover:text-foreground"
            >
              <CompanyLogo
                name={companyQuery.data.name}
                logoUrl={companyQuery.data.logo_url}
                size="sm"
              />
              {companyQuery.data.name}
            </Link>
          ) : null
        }
        title={source.display_name}
        description={`Key: ${source.provider_key} · Interval: ${formatInterval(source.scan_interval_minutes)}`}
        badge={
          <>
            <ProviderBadge kind={source.provider_kind} />
            <SourceHealthBadge source={source} />
          </>
        }
        actions={
          <>
            {source.careers_url ? (
              <Button asChild variant="outline" size="sm">
                <a href={source.careers_url} target="_blank" rel="noreferrer">
                  Careers
                  <ExternalLink className="h-3.5 w-3.5" strokeWidth={1.5} />
                </a>
              </Button>
            ) : null}
            <Button
              variant="brand"
              size="sm"
              disabled={triggerScan.isPending || isPolling}
              onClick={() => void handleScanNow()}
            >
              {isPolling ? (
                <>
                  <Loader2 className="h-4 w-4 animate-spin" />
                  Scanning…
                </>
              ) : (
                <>
                  <Play className="h-4 w-4" strokeWidth={1.5} />
                  Scan now
                </>
              )}
            </Button>
            <Button variant="outline" size="sm" onClick={() => setEditOpen(true)}>
              <Pencil className="h-4 w-4" strokeWidth={1.5} />
              Edit
            </Button>
            <Button variant="destructive" size="sm" onClick={() => setConfirmDelete(true)}>
              <Trash2 className="h-4 w-4" strokeWidth={1.5} />
              Delete
            </Button>
          </>
        }
      />

      {/* Health telemetry ledger */}
      <div className="grid grid-cols-2 gap-px overflow-hidden rounded-[14px] border border-border bg-border shadow-[0_1px_3px_rgba(22,24,23,0.035)] dark:shadow-none lg:grid-cols-4">
        <StatCard
          variant="ledger"
          compact
          label="Last success"
          value={formatCompactRelativeTime(source.last_success_at)}
          hint={formatAbsoluteTime(source.last_success_at)}
        />
        <StatCard
          variant="ledger"
          compact
          label="Next scheduled scan"
          value={
            source.next_scan_at ? formatCompactRelativeTime(source.next_scan_at) : "Not scheduled"
          }
          hint={formatAbsoluteTime(source.next_scan_at)}
        />
        <StatCard
          variant="ledger"
          compact
          label="Last postings"
          value={source.last_posting_count !== null ? String(source.last_posting_count) : "—"}
          hint="Baseline for anomaly guard"
        />
        <StatCard
          variant="ledger"
          compact
          label="Failures"
          value={String(source.consecutive_failures)}
          hint={source.enabled ? "Auto-pauses at 5 failures" : "Currently disabled"}
          tone={source.consecutive_failures > 0 ? "danger" : "default"}
          action={
            <Switch
              aria-label="Toggle source enabled"
              checked={source.enabled}
              disabled={toggleEnabledMutation.isPending}
              onCheckedChange={(checked) => void handleToggleEnabled(checked)}
            />
          }
        />
      </div>

      {/* Last error callout */}
      {source.last_error ? (
        <Card className="border-status-danger-border bg-status-danger-bg/50">
          <CardHeader className="pb-2">
            <CardTitle className="flex items-center gap-2 text-sm text-status-danger">
              <AlertTriangle className="h-4 w-4 shrink-0" strokeWidth={1.5} />
              Last recorded error ({formatCompactRelativeTime(source.last_error_at)})
            </CardTitle>
          </CardHeader>
          <CardContent>
            <pre className="overflow-x-auto rounded-lg border border-border bg-card p-3 font-mono text-xs whitespace-pre-wrap break-words">
              {source.last_error}
            </pre>
          </CardContent>
        </Card>
      ) : null}

      {/* Postings trend chart */}
      {chartData.length > 1 ? (
        <Card>
          <CardHeader>
            <CardTitle>Postings seen over time</CardTitle>
            <CardDescription>Recent scan runs for {source.display_name}</CardDescription>
          </CardHeader>
          <CardContent>
            <div className="h-56 w-full min-w-0">
              <ResponsiveContainer width="100%" height="100%">
                <LineChart data={chartData} margin={{ top: 8, right: 16, left: -12, bottom: 4 }}>
                  <CartesianGrid
                    strokeDasharray="2 4"
                    vertical={false}
                    stroke="var(--color-border)"
                  />
                  <XAxis
                    dataKey="time"
                    tick={{
                      fontSize: 11,
                      fill: "var(--color-muted-foreground)",
                      fontFamily: "var(--font-mono)",
                    }}
                    axisLine={{ stroke: "var(--color-border)" }}
                    tickLine={false}
                  />
                  <YAxis
                    allowDecimals={false}
                    tick={{
                      fontSize: 11,
                      fill: "var(--color-muted-foreground)",
                      fontFamily: "var(--font-mono)",
                    }}
                    axisLine={false}
                    tickLine={false}
                  />
                  <Tooltip
                    contentStyle={{
                      backgroundColor: "var(--color-popover)",
                      border: "1px solid var(--color-input)",
                      borderRadius: "8px",
                      fontSize: "12px",
                      color: "var(--color-popover-foreground)",
                    }}
                  />
                  <Line
                    type="monotone"
                    dataKey="postings"
                    stroke="var(--color-brand)"
                    strokeWidth={2}
                    dot={{ r: 3, fill: "var(--color-brand)" }}
                  />
                </LineChart>
              </ResponsiveContainer>
            </div>
          </CardContent>
        </Card>
      ) : null}

      {/* Scan Runs history */}
      <Card className="overflow-hidden">
        <CardHeader>
          <CardTitle>Scan run history</CardTitle>
          <CardDescription>Select any run to inspect full metadata and errors</CardDescription>
        </CardHeader>
        {runsQuery.isLoading ? (
          <div className="space-y-2 p-4 sm:p-5">
            <Skeleton className="h-10 w-full" />
            <Skeleton className="h-10 w-full" />
          </div>
        ) : runs.length === 0 ? (
          <CardContent>
            <EmptyState
              title="No scan runs yet"
              description="Click Scan now above to queue the first scan with the worker."
              action={
                <Button
                  size="sm"
                  disabled={triggerScan.isPending || isPolling}
                  onClick={() => void handleScanNow()}
                >
                  <Play className="h-4 w-4" strokeWidth={1.5} />
                  Scan now
                </Button>
              }
            />
          </CardContent>
        ) : isMobile ? (
          <>
            <div className="divide-y divide-border">
              {runs.map((run) => (
                <button
                  key={run.id}
                  type="button"
                  onClick={() => setSelectedRunId(run.id)}
                  className="flex w-full flex-col gap-2 p-4 text-left transition-colors duration-150 hover:bg-surface-subtle/50 cursor-pointer"
                >
                  <div className="flex items-center justify-between gap-2">
                    <ScanStatusBadge status={run.status} />
                    <span
                      className="font-mono text-xs tabular-nums text-muted-foreground"
                      title={formatAbsoluteTime(run.started_at)}
                    >
                      {formatCompactRelativeTime(run.started_at)}
                    </span>
                  </div>
                  <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-muted-foreground">
                    <span>
                      Seen:{" "}
                      <span className="font-mono font-medium tabular-nums text-foreground">
                        {run.postings_seen}
                      </span>
                    </span>
                    <span className="font-mono tabular-nums">
                      Duration: {formatDurationMs(run.started_at, run.finished_at)}
                    </span>
                    <span className="font-mono tabular-nums">HTTP: {run.http_requests}</span>
                  </div>
                  {run.error_type ? (
                    <p className="truncate font-mono text-xs text-status-danger">
                      {run.error_type}
                    </p>
                  ) : null}
                </button>
              ))}
            </div>

            <PaginationBar
              page={runsQuery.data?.page ?? 1}
              pages={runsQuery.data?.pages ?? 1}
              total={runsQuery.data?.total ?? 0}
              onPageChange={setRunsPage}
            />
          </>
        ) : (
          <>
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Started</TableHead>
                  <TableHead>Duration</TableHead>
                  <TableHead>Status</TableHead>
                  <TableHead className="text-right">Seen</TableHead>
                  <TableHead className="text-right">HTTP requests</TableHead>
                  <TableHead>Error</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {runs.map((run) => (
                  <TableRow
                    key={run.id}
                    className="cursor-pointer"
                    onClick={() => setSelectedRunId(run.id)}
                  >
                    <TableCell
                      className="font-mono text-xs tabular-nums whitespace-nowrap"
                      title={formatAbsoluteTime(run.started_at)}
                    >
                      {formatCompactRelativeTime(run.started_at)}
                    </TableCell>
                    <TableCell className="font-mono text-xs tabular-nums text-muted-foreground">
                      {formatDurationMs(run.started_at, run.finished_at)}
                    </TableCell>
                    <TableCell>
                      <ScanStatusBadge status={run.status} />
                    </TableCell>
                    <TableCell className="text-right font-mono font-medium tabular-nums">
                      {run.postings_seen}
                    </TableCell>
                    <TableCell className="text-right font-mono tabular-nums text-muted-foreground">
                      {run.http_requests}
                    </TableCell>
                    <TableCell className="max-w-xs truncate font-mono text-xs text-muted-foreground">
                      {run.error_type ?? "—"}
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>

            <PaginationBar
              page={runsQuery.data?.page ?? 1}
              pages={runsQuery.data?.pages ?? 1}
              total={runsQuery.data?.total ?? 0}
              onPageChange={setRunsPage}
            />
          </>
        )}
      </Card>

      {/* Run Detail Dialog */}
      <Dialog
        open={Boolean(selectedRun)}
        onOpenChange={(open) => {
          if (!open) setSelectedRunId(null);
        }}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle className="flex flex-wrap items-center gap-2">
              Scan run details
              {selectedRun ? <ScanStatusBadge status={selectedRun.status} /> : null}
            </DialogTitle>
            <DialogDescription className="break-all font-mono text-xs">
              {selectedRun?.id}
            </DialogDescription>
          </DialogHeader>
          {selectedRun ? (
            <div className="space-y-4 text-sm">
              <dl className="grid grid-cols-2 gap-3">
                <div>
                  <dt className="text-xs text-muted-foreground">Started</dt>
                  <dd className="font-mono text-xs tabular-nums">
                    {formatAbsoluteTime(selectedRun.started_at)}
                  </dd>
                </div>
                <div>
                  <dt className="text-xs text-muted-foreground">Finished</dt>
                  <dd className="font-mono text-xs tabular-nums">
                    {formatAbsoluteTime(selectedRun.finished_at)}
                  </dd>
                </div>
                <div>
                  <dt className="text-xs text-muted-foreground">Postings seen</dt>
                  <dd className="font-mono font-medium tabular-nums">
                    {selectedRun.postings_seen}
                  </dd>
                </div>
                <div>
                  <dt className="text-xs text-muted-foreground">HTTP requests</dt>
                  <dd className="font-mono font-medium tabular-nums">
                    {selectedRun.http_requests}
                  </dd>
                </div>
                <div>
                  <dt className="text-xs text-muted-foreground">Complete scan</dt>
                  <dd>{selectedRun.is_complete ? "Yes" : "No"}</dd>
                </div>
                <div>
                  <dt className="text-xs text-muted-foreground">Duration</dt>
                  <dd className="font-mono text-xs tabular-nums">
                    {formatDurationMs(selectedRun.started_at, selectedRun.finished_at)}
                  </dd>
                </div>
              </dl>
              {selectedRun.error_detail ? (
                <div className="space-y-1.5">
                  <p className="text-xs font-medium text-status-danger">
                    {selectedRun.error_type ?? "Error detail"}
                  </p>
                  <pre className="max-h-56 overflow-auto rounded-lg border border-border bg-surface-subtle p-3 font-mono text-xs whitespace-pre-wrap break-words">
                    {selectedRun.error_detail}
                  </pre>
                </div>
              ) : null}
            </div>
          ) : null}
        </DialogContent>
      </Dialog>

      {/* Edit Source Dialog */}
      <Dialog
        open={editOpen}
        onOpenChange={(open) => {
          if (editSourceMutation.isPending && !open) return;
          setEditOpen(open);
        }}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Edit job source</DialogTitle>
            <DialogDescription>
              Re-enabling a paused source automatically resets its failure counter
            </DialogDescription>
          </DialogHeader>
          <form onSubmit={handleSaveEdit} className="space-y-4">
            <div className="space-y-1.5">
              <Label htmlFor="edit-src-name">Display name</Label>
              <Input
                id="edit-src-name"
                value={editName}
                onChange={(e) => setEditName(e.target.value)}
                required
              />
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="edit-src-interval">Scan interval (minutes)</Label>
              <Input
                id="edit-src-interval"
                type="number"
                min={15}
                max={10080}
                value={editInterval}
                onChange={(e) => setEditInterval(e.target.value)}
                required
              />
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="edit-src-url">Careers URL</Label>
              <Input
                id="edit-src-url"
                value={editCareersUrl}
                onChange={(e) => setEditCareersUrl(e.target.value)}
                placeholder="https://..."
              />
            </div>

            <div className="flex items-center gap-3">
              <Switch
                id="edit-src-enabled"
                checked={editEnabled}
                onCheckedChange={setEditEnabled}
              />
              <Label htmlFor="edit-src-enabled" className="cursor-pointer">
                Enabled for periodic scanning
              </Label>
            </div>

            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => setEditOpen(false)}>
                Cancel
              </Button>
              <Button type="submit" disabled={editSourceMutation.isPending}>
                {editSourceMutation.isPending ? "Saving…" : "Save changes"}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      <ConfirmDialog
        open={confirmDelete}
        onOpenChange={setConfirmDelete}
        title={`Delete ${source.display_name}?`}
        description="This permanently removes the job source and all of its scan run history."
        confirmLabel="Delete source"
        destructive
        isPending={deleteSource.isPending}
        onConfirm={() => void handleDelete()}
      />
    </div>
  );
}
