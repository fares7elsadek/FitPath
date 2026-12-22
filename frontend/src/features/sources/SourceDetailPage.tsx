import { useQueryClient } from "@tanstack/react-query";
import {
  AlertTriangle,
  ArrowLeft,
  ExternalLink,
  Loader2,
  Pencil,
  Play,
  Trash2,
} from "lucide-react";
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
  formatDurationMs,
  formatInterval,
  formatRelativeTime,
} from "@/lib/format";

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
  const updateSource = useUpdateSourceMutation();
  const deleteSource = useDeleteSourceMutation();

  // Reset local view/polling state if navigating between different sources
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

  // Edit form state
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

  // Detect scan completion (or automatically watch a run that is already in progress)
  // using run IDs and status transitions rather than comparing client vs server clocks.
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

  // Safety timeout so polling never runs indefinitely if the worker is offline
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
    return [...items]
      .reverse()
      .map((run) => ({
        time: formatAbsoluteTime(run.started_at).slice(0, 12),
        postings: run.postings_seen,
        status: run.status,
      }));
  }, [runsQuery.data]);

  if (sourceQuery.isLoading) {
    return (
      <div className="space-y-4">
        <Skeleton className="h-10 w-72" />
        <div className="grid gap-4 sm:grid-cols-4">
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
  const selectedRun = selectedRunId
    ? (runs.find((r) => r.id === selectedRunId) ?? null)
    : null;

  async function handleScanNow() {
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
    try {
      await updateSource.mutateAsync({
        sourceId: source.id,
        body: { enabled: nextEnabled },
      });
      toast.success(
        nextEnabled ? "Source enabled and failure counter reset" : "Source disabled",
      );
    } catch (err) {
      toast.error(toUiError(err).message);
    }
  }

  async function handleSaveEdit(event: FormEvent) {
    event.preventDefault();
    const interval = Number.parseInt(editInterval, 10);
    if (Number.isNaN(interval) || interval < 15 || interval > 10080) {
      toast.error("Interval must be between 15 and 10,080 minutes.");
      return;
    }
    try {
      await updateSource.mutateAsync({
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
      <div className="flex items-center justify-between gap-2 text-sm text-muted-foreground">
        <Link to="/sources" className="inline-flex items-center gap-1 hover:text-foreground">
          <ArrowLeft className="h-4 w-4" />
          Job Sources
        </Link>
        {companyQuery.data ? (
          <Link
            to={`/companies/${companyQuery.data.id}`}
            className="inline-flex items-center gap-2 hover:text-foreground"
          >
            <CompanyLogo
              name={companyQuery.data.name}
              logoUrl={companyQuery.data.logo_url}
              size="sm"
            />
            {companyQuery.data.name}
          </Link>
        ) : null}
      </div>

      <PageHeader
        title={source.display_name}
        description={`Key: ${source.provider_key} · Interval: ${formatInterval(source.scan_interval_minutes)}`}
        actions={
          <>
            <ProviderBadge kind={source.provider_kind} />
            <SourceHealthBadge source={source} />
            {source.careers_url ? (
              <Button asChild variant="outline" size="sm">
                <a href={source.careers_url} target="_blank" rel="noreferrer">
                  Careers
                  <ExternalLink className="h-3.5 w-3.5" />
                </a>
              </Button>
            ) : null}
            <Button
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
                  <Play className="h-4 w-4" />
                  Scan now
                </>
              )}
            </Button>
            <Button variant="outline" size="sm" onClick={() => setEditOpen(true)}>
              <Pencil className="h-4 w-4" />
              Edit
            </Button>
            <Button variant="destructive" size="sm" onClick={() => setConfirmDelete(true)}>
              <Trash2 className="h-4 w-4" />
              Delete
            </Button>
          </>
        }
      />

      {/* Health summary cards */}
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <MetricCard
          label="Last Success"
          value={formatRelativeTime(source.last_success_at)}
          sub={formatAbsoluteTime(source.last_success_at)}
        />
        <MetricCard
          label="Next Scheduled Scan"
          value={source.next_scan_at ? formatRelativeTime(source.next_scan_at) : "Not scheduled"}
          sub={formatAbsoluteTime(source.next_scan_at)}
        />
        <MetricCard
          label="Last Postings Count"
          value={source.last_posting_count !== null ? String(source.last_posting_count) : "—"}
          sub="Baseline for anomaly guard"
        />
        <MetricCard
          label="Consecutive Failures"
          value={String(source.consecutive_failures)}
          sub={
            source.enabled ? "Auto-pauses at 5 failures" : "Currently disabled"
          }
          action={
            <Switch
              aria-label="Toggle source enabled"
              checked={source.enabled}
              onCheckedChange={(checked) => void handleToggleEnabled(checked)}
            />
          }
        />
      </div>

      {/* Last error callout */}
      {source.last_error ? (
        <Card className="border-red-500/30 bg-red-500/5">
          <CardHeader className="pb-2">
            <CardTitle className="flex items-center gap-2 text-sm text-red-600 dark:text-red-400">
              <AlertTriangle className="h-4 w-4" />
              Last Recorded Error ({formatRelativeTime(source.last_error_at)})
            </CardTitle>
          </CardHeader>
          <CardContent>
            <pre className="overflow-x-auto rounded-md bg-muted p-3 font-mono text-xs whitespace-pre-wrap">
              {source.last_error}
            </pre>
          </CardContent>
        </Card>
      ) : null}

      {/* Postings trend chart */}
      {chartData.length > 1 ? (
        <Card>
          <CardHeader>
            <CardTitle>Postings Seen Over Time</CardTitle>
            <CardDescription>Recent scan runs for {source.display_name}.</CardDescription>
          </CardHeader>
          <CardContent>
            <div className="h-56 w-full">
              <ResponsiveContainer width="100%" height="100%">
                <LineChart data={chartData} margin={{ top: 8, right: 16, left: -12, bottom: 4 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke="var(--color-border)" />
                  <XAxis
                    dataKey="time"
                    tick={{ fontSize: 11, fill: "var(--color-muted-foreground)" }}
                  />
                  <YAxis
                    allowDecimals={false}
                    tick={{ fontSize: 11, fill: "var(--color-muted-foreground)" }}
                  />
                  <Tooltip
                    contentStyle={{
                      backgroundColor: "var(--color-card)",
                      border: "1px solid var(--color-border)",
                      borderRadius: "8px",
                      fontSize: "12px",
                    }}
                  />
                  <Line
                    type="monotone"
                    dataKey="postings"
                    stroke="var(--color-primary)"
                    strokeWidth={2}
                    dot={{ r: 3 }}
                  />
                </LineChart>
              </ResponsiveContainer>
            </div>
          </CardContent>
        </Card>
      ) : null}

      {/* Scan Runs table */}
      <Card className="overflow-hidden">
        <CardHeader>
          <CardTitle>Scan Run History</CardTitle>
          <CardDescription>Click any row to inspect full run metadata and error details.</CardDescription>
        </CardHeader>
        {runsQuery.isLoading ? (
          <div className="space-y-2 p-5">
            <Skeleton className="h-9 w-full" />
            <Skeleton className="h-9 w-full" />
          </div>
        ) : runs.length === 0 ? (
          <CardContent>
            <EmptyState
              title="No scan runs yet"
              description="Click 'Scan now' above to queue the first scan with the worker."
              action={
                <Button
                  size="sm"
                  disabled={triggerScan.isPending || isPolling}
                  onClick={() => void handleScanNow()}
                >
                  <Play className="h-4 w-4" />
                  Scan now
                </Button>
              }
            />
          </CardContent>
        ) : (
          <>
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Started</TableHead>
                  <TableHead>Duration</TableHead>
                  <TableHead>Status</TableHead>
                  <TableHead>Seen</TableHead>
                  <TableHead>HTTP Requests</TableHead>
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
                      className="text-xs"
                      title={formatAbsoluteTime(run.started_at)}
                    >
                      {formatRelativeTime(run.started_at)}
                    </TableCell>
                    <TableCell className="text-xs text-muted-foreground">
                      {formatDurationMs(run.started_at, run.finished_at)}
                    </TableCell>
                    <TableCell>
                      <ScanStatusBadge status={run.status} />
                    </TableCell>
                    <TableCell className="font-medium">{run.postings_seen}</TableCell>
                    <TableCell className="text-muted-foreground">{run.http_requests}</TableCell>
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
            <DialogTitle className="flex items-center gap-2">
              Scan Run Details
              {selectedRun ? <ScanStatusBadge status={selectedRun.status} /> : null}
            </DialogTitle>
            <DialogDescription className="font-mono text-xs">
              {selectedRun?.id}
            </DialogDescription>
          </DialogHeader>
          {selectedRun ? (
            <div className="space-y-4 text-sm">
              <dl className="grid grid-cols-2 gap-3">
                <div>
                  <dt className="text-xs text-muted-foreground">Started</dt>
                  <dd>{formatAbsoluteTime(selectedRun.started_at)}</dd>
                </div>
                <div>
                  <dt className="text-xs text-muted-foreground">Finished</dt>
                  <dd>{formatAbsoluteTime(selectedRun.finished_at)}</dd>
                </div>
                <div>
                  <dt className="text-xs text-muted-foreground">Postings Seen</dt>
                  <dd className="font-medium">{selectedRun.postings_seen}</dd>
                </div>
                <div>
                  <dt className="text-xs text-muted-foreground">HTTP Requests</dt>
                  <dd className="font-medium">{selectedRun.http_requests}</dd>
                </div>
                <div>
                  <dt className="text-xs text-muted-foreground">Complete Scan</dt>
                  <dd>{selectedRun.is_complete ? "Yes" : "No"}</dd>
                </div>
                <div>
                  <dt className="text-xs text-muted-foreground">Duration</dt>
                  <dd>{formatDurationMs(selectedRun.started_at, selectedRun.finished_at)}</dd>
                </div>
              </dl>
              {selectedRun.error_detail ? (
                <div className="space-y-1">
                  <p className="text-xs font-medium text-destructive">
                    {selectedRun.error_type ?? "Error detail"}
                  </p>
                  <pre className="max-h-56 overflow-auto rounded-md bg-muted p-3 font-mono text-xs whitespace-pre-wrap">
                    {selectedRun.error_detail}
                  </pre>
                </div>
              ) : null}
            </div>
          ) : null}
        </DialogContent>
      </Dialog>

      {/* Edit Source Dialog */}
      <Dialog open={editOpen} onOpenChange={setEditOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Edit Job Source</DialogTitle>
            <DialogDescription>
              Re-enabling a paused source automatically resets its failure counter.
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
                placeholder="https://…"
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
              <Button variant="outline" onClick={() => setEditOpen(false)}>
                Cancel
              </Button>
              <Button type="submit" disabled={updateSource.isPending}>
                {updateSource.isPending ? "Saving…" : "Save changes"}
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

function MetricCard({
  label,
  value,
  sub,
  action,
}: {
  label: string;
  value: string;
  sub: string;
  action?: React.ReactNode;
}) {
  return (
    <Card>
      <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
        <CardTitle className="text-xs font-medium uppercase tracking-wider text-muted-foreground">
          {label}
        </CardTitle>
        {action}
      </CardHeader>
      <CardContent>
        <div className="text-lg font-semibold tracking-tight">{value}</div>
        <p className="mt-0.5 truncate text-xs text-muted-foreground">{sub}</p>
      </CardContent>
    </Card>
  );
}
