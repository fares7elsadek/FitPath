import {
  AlertTriangle,
  ArrowRight,
  Briefcase,
  Building2,
  CalendarClock,
  CheckCircle2,
  ClipboardList,
  Clock,
  Loader2,
  PauseCircle,
  Play,
  Plus,
  Radar,
  RefreshCw,
  SlidersHorizontal,
} from "lucide-react";
import { useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { toast } from "sonner";

import { useApplicationsBoardQuery } from "@/api/queries/applications";
import { useCompaniesQuery } from "@/api/queries/companies";
import { useJobStatsQuery } from "@/api/queries/jobs";
import {
  useSourcesQuery,
  useTriggerScanMutation,
  useUpdateSourceMutation,
} from "@/api/queries/sources";
import { FitpathyAvatar } from "@/components/brand/FitpathyAvatar";
import {
  FitpathyRunButton,
  FitpathyStatusBadge,
} from "@/components/brand/FitpathyRunPanel";
import { EmptyState } from "@/components/common/EmptyState";
import { ErrorState } from "@/components/common/ErrorState";
import { PageHeader } from "@/components/common/PageHeader";
import { StatCard } from "@/components/common/StatCard";
import { ProviderBadge, SourceHealthBadge } from "@/components/common/StatusBadges";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { useFitpathyRunner } from "@/features/filters/useFitpathyRunner";
import { toUiError } from "@/lib/errors";
import { formatAbsoluteTime, formatRelativeTime } from "@/lib/format";
import { getSourceHealth } from "@/lib/source-health";
import { cn } from "@/lib/utils";

export function DashboardPage() {
  const sourcesQuery = useSourcesQuery({ page: 1, size: 100 }, { refetchInterval: 30_000 });
  const companiesQuery = useCompaniesQuery({ page: 1, size: 1 });
  const jobStatsQuery = useJobStatsQuery({ refetchInterval: 30_000 });
  const appBoardQuery = useApplicationsBoardQuery(false, { refetchInterval: 30_000 });
  const fitpathy = useFitpathyRunner();

  const triggerScan = useTriggerScanMutation();
  const updateSource = useUpdateSourceMutation();

  const [scanningSourceIds, setScanningSourceIds] = useState<Set<string>>(() => new Set());
  const [reenablingSourceIds, setReenablingSourceIds] = useState<Set<string>>(() => new Set());

  const stats = useMemo(() => {
    const items = sourcesQuery.data?.items ?? [];
    const totalSources = sourcesQuery.data?.total ?? 0;
    const enabledCount = items.filter((s) => s.enabled).length;
    const failing = items.filter((s) => s.enabled && s.consecutive_failures > 0);
    const autoPaused = items.filter((s) => !s.enabled && Boolean(s.last_error));
    const needsAttention = [...autoPaused, ...failing];

    const upcoming = [...items]
      .filter((s) => s.enabled && s.next_scan_at)
      .sort(
        (a, b) => new Date(a.next_scan_at!).getTime() - new Date(b.next_scan_at!).getTime(),
      )
      .slice(0, 5);

    const recent = [...items]
      .filter((s) => s.last_success_at)
      .sort(
        (a, b) =>
          new Date(b.last_success_at!).getTime() - new Date(a.last_success_at!).getTime(),
      )
      .slice(0, 5);

    const chartData = items
      .filter((s) => (s.last_posting_count ?? 0) > 0)
      .sort((a, b) => (b.last_posting_count ?? 0) - (a.last_posting_count ?? 0))
      .slice(0, 10)
      .map((s) => ({
        name: s.display_name.length > 14 ? `${s.display_name.slice(0, 13)}…` : s.display_name,
        postings: s.last_posting_count ?? 0,
      }));

    return {
      totalSources,
      enabledCount,
      failingCount: failing.length,
      autoPausedCount: autoPaused.length,
      needsAttention,
      upcoming,
      recent,
      chartData,
    };
  }, [sourcesQuery.data]);

  async function handleQuickScan(sourceId: string, name: string) {
    setScanningSourceIds((prev) => new Set(prev).add(sourceId));
    try {
      const res = await triggerScan.mutateAsync(sourceId);
      if (res.enqueued) {
        toast.success(`Scan queued for ${name}`);
      } else {
        toast.info(`Scan already queued for ${name}`);
      }
    } catch (err) {
      toast.error(toUiError(err).message);
    } finally {
      setScanningSourceIds((prev) => {
        const next = new Set(prev);
        next.delete(sourceId);
        return next;
      });
    }
  }

  async function handleReenable(sourceId: string, name: string) {
    setReenablingSourceIds((prev) => new Set(prev).add(sourceId));
    try {
      await updateSource.mutateAsync({ sourceId, body: { enabled: true } });
      toast.success(`Re-enabled ${name} and reset failure count`);
    } catch (err) {
      toast.error(toUiError(err).message);
    } finally {
      setReenablingSourceIds((prev) => {
        const next = new Set(prev);
        next.delete(sourceId);
        return next;
      });
    }
  }

  function handleRefreshAll() {
    void sourcesQuery.refetch();
    void companiesQuery.refetch();
    void jobStatsQuery.refetch();
    void appBoardQuery.refetch();
  }

  const isSourcesLoading = sourcesQuery.isLoading || companiesQuery.isLoading;
  const isAnyFetching =
    sourcesQuery.isFetching || jobStatsQuery.isFetching || appBoardQuery.isFetching;

  const fitpathyCount = jobStatsQuery.data?.by_decision.approved_by_fitpathy ?? 0;
  const relevantCount = jobStatsQuery.data?.by_decision.relevant ?? 0;
  const reviewCount = jobStatsQuery.data?.by_decision.needs_review ?? 0;
  const newToday = jobStatsQuery.data?.new_today ?? 0;

  const appCounts = appBoardQuery.data?.counts_by_status ?? {};
  const interviewCount =
    (appCounts.screening ?? 0) +
    (appCounts.assessment ?? 0) +
    (appCounts.interview ?? 0) +
    (appCounts.final_interview ?? 0);
  const overdueFollowUps = appBoardQuery.data?.overdue_follow_ups ?? 0;

  const aiStatus = fitpathy.aiStatus;
  const agentName = fitpathy.agentName;
  const agentPending = fitpathy.pendingJobs;
  const agentQuotaPct = fitpathy.quotaPct;

  return (
    <div className="space-y-6">
      <PageHeader
        title="Dashboard"
        description="Your autonomous job-search command center, Fitpathy evaluations, and ATS health."
        actions={
          <>
            <Button
              variant="outline"
              size="sm"
              onClick={handleRefreshAll}
              disabled={isAnyFetching}
            >
              <RefreshCw className={`h-4 w-4 ${isAnyFetching ? "animate-spin" : ""}`} />
              Refresh
            </Button>
            <Button asChild size="sm">
              <Link to="/sources/new">
                <Plus className="h-4 w-4" />
                Add source
              </Link>
            </Button>
          </>
        }
      />

      {sourcesQuery.isError && jobStatsQuery.isError ? (
        <ErrorState
          title="Could not load dashboard metrics"
          description="Failed to fetch job and source data from the API."
          onRetry={handleRefreshAll}
        />
      ) : null}

      {/* Fitpathy Agent Command Briefing */}
      {aiStatus ? (
        <Card className="border-agent-border/75 bg-card overflow-hidden">
          <CardContent className="p-4 sm:p-5 space-y-3.5">
            <div className="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
              <div className="flex items-start gap-3.5 min-w-0">
                <FitpathyAvatar
                  size="lg"
                  state={
                    !aiStatus.enabled
                      ? "offline"
                      : fitpathy.isRunning
                        ? "thinking"
                        : agentPending > 0
                          ? "active"
                          : "idle"
                  }
                />
                <div className="min-w-0 space-y-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <h2 className="font-display text-base font-bold tracking-tight text-foreground">
                      {agentName} AI Agent
                    </h2>
                    <FitpathyStatusBadge runner={fitpathy} />
                    {aiStatus.model_id ? (
                      <span className="rounded-md border border-border/80 bg-surface-subtle px-2 py-0.5 font-mono text-[11px] text-muted-foreground">
                        {aiStatus.model_id}
                      </span>
                    ) : null}
                  </div>
                  <p className="text-sm leading-relaxed text-muted-foreground">
                    {!aiStatus.enabled
                      ? "Enable Fitpathy AI in Filter Settings to automatically verify and score discovered jobs against your background."
                      : fitpathy.isRunning
                        ? fitpathy.statusMessage
                        : agentPending > 0
                          ? `${fitpathy.statusMessage} (${fitpathyCount} approved so far).`
                          : `${fitpathyCount} open job${fitpathyCount === 1 ? "" : "s"} verified and approved by ${agentName}. Monitoring ${stats.enabledCount} active ATS feed${stats.enabledCount === 1 ? "" : "s"}.`}
                  </p>
                  {aiStatus.enabled && aiStatus.daily_batch_limit > 0 ? (
                    <div className="flex flex-wrap items-center gap-3 pt-1 text-xs text-muted-foreground">
                      <div className="flex items-center gap-2">
                        <span>Daily quota:</span>
                        <div className="h-1.5 w-24 overflow-hidden rounded-full bg-surface-subtle">
                          <div
                            className="h-full rounded-full bg-agent transition-all"
                            style={{ width: `${agentQuotaPct}%` }}
                          />
                        </div>
                        <span className="font-mono text-[11px] tabular-nums text-foreground">
                          {aiStatus.batches_used_today}/{aiStatus.daily_batch_limit}
                        </span>
                      </div>
                      <span className="text-border">•</span>
                      <span className="font-mono text-[11px] tabular-nums">
                        Batch size: {aiStatus.batch_size}
                      </span>
                    </div>
                  ) : null}
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2 shrink-0">
                {aiStatus.enabled ? (
                  <>
                    <FitpathyRunButton runner={fitpathy} />
                    <Button asChild variant="outline" size="sm">
                      <Link to="/jobs?decision=approved_by_fitpathy">
                        Approved ({fitpathyCount})
                        <ArrowRight className="h-3.5 w-3.5" />
                      </Link>
                    </Button>
                  </>
                ) : (
                  <Button asChild variant="outline" size="sm">
                    <Link to="/filters">
                      <SlidersHorizontal className="h-3.5 w-3.5" />
                      Configure {agentName}
                    </Link>
                  </Button>
                )}
              </div>
            </div>

            {fitpathy.isRunning ? (
              <div className="space-y-1.5 border-t border-border/60 pt-3">
                <div
                  className="h-2 w-full overflow-hidden rounded-full bg-surface-subtle"
                  role="progressbar"
                  aria-label={`${agentName} evaluation progress`}
                  aria-valuenow={fitpathy.progressPct ?? 0}
                  aria-valuemin={0}
                  aria-valuemax={100}
                >
                  <div
                    className={cn(
                      "h-full rounded-full bg-agent transition-all duration-500",
                      !fitpathy.progressPct && "w-1/6 animate-pulse",
                    )}
                    style={
                      fitpathy.progressPct && fitpathy.progressPct > 0
                        ? { width: `${Math.max(6, fitpathy.progressPct)}%` }
                        : undefined
                    }
                  />
                </div>
                <div className="flex items-center justify-between text-[11px] text-muted-foreground">
                  <span>Draining pending queue automatically in safe batches · polling every 3s</span>
                  <span className="font-mono font-semibold tabular-nums text-agent">
                    {fitpathy.evaluatedInRun > 0
                      ? `${fitpathy.evaluatedInRun}/${fitpathy.initialPending} evaluated`
                      : `${agentPending} remaining`}
                  </span>
                </div>
              </div>
            ) : null}
          </CardContent>
        </Card>
      ) : null}

      {/* Primary Job Search Momentum KPIs */}
      <section
        aria-label="Job search highlights"
        className="grid grid-cols-2 gap-3 sm:gap-4 lg:grid-cols-4"
      >
        <StatCard
          label="Relevant Jobs"
          value={jobStatsQuery.isLoading ? null : fitpathyCount + relevantCount}
          hint={
            fitpathyCount > 0
              ? `${fitpathyCount} approved by ${agentName}`
              : `${newToday} discovered in 24h`
          }
          icon={<Briefcase className="h-4 w-4" />}
          tone={fitpathyCount > 0 ? "agent" : "primary"}
          to={fitpathyCount > 0 ? "/jobs?decision=approved_by_fitpathy" : "/jobs?decision=relevant"}
        />
        <StatCard
          label="Needs Review"
          value={jobStatsQuery.isLoading ? null : reviewCount}
          hint="Manual or AI check suggested"
          icon={<Clock className="h-4 w-4" />}
          tone="warning"
          to="/jobs?decision=needs_review"
        />
        <StatCard
          label="Active Applications"
          value={appBoardQuery.isLoading ? null : (appBoardQuery.data?.total_active ?? 0)}
          hint={`${interviewCount} in interview stages`}
          icon={<ClipboardList className="h-4 w-4" />}
          tone="info"
          to="/applications"
        />
        <StatCard
          label="Follow-ups Due"
          value={appBoardQuery.isLoading ? null : overdueFollowUps}
          hint={overdueFollowUps > 0 ? "Action needed today" : "All caught up"}
          icon={<CalendarClock className="h-4 w-4" />}
          tone={overdueFollowUps > 0 ? "danger" : "success"}
          to="/applications"
        />
      </section>

      {/* Needs Attention Alert Banner */}
      {!isSourcesLoading && stats.needsAttention.length > 0 ? (
        <Card className="border-status-warning-border bg-status-warning-bg/35">
          <CardHeader>
            <CardTitle className="flex items-center gap-2 text-status-warning">
              <AlertTriangle className="h-4 w-4 shrink-0" />
              Needs Attention ({stats.needsAttention.length})
            </CardTitle>
            <CardDescription>
              Sources with recent failures or auto-paused by the failure backoff guard.
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-2.5">
            {stats.needsAttention.map((source) => {
              const health = getSourceHealth(source);
              const isScanning = scanningSourceIds.has(source.id);
              const isReenabling = reenablingSourceIds.has(source.id);
              return (
                <div
                  key={source.id}
                  className="flex flex-col gap-3 rounded-xl border border-border/80 bg-card p-3.5 sm:flex-row sm:items-center sm:justify-between"
                >
                  <div className="min-w-0 space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <Link
                        to={`/sources/${source.id}`}
                        className="font-semibold hover:text-primary hover:underline"
                      >
                        {source.display_name}
                      </Link>
                      <ProviderBadge kind={source.provider_kind} />
                      <SourceHealthBadge source={source} />
                    </div>
                    {source.last_error ? (
                      <p className="line-clamp-2 text-xs text-muted-foreground break-words">
                        {source.last_error}
                      </p>
                    ) : null}
                  </div>
                  <div className="flex shrink-0 flex-wrap items-center gap-2">
                    {health.kind === "paused" ? (
                      <Button
                        size="sm"
                        variant="outline"
                        className="flex-1 sm:flex-initial"
                        onClick={() => void handleReenable(source.id, source.display_name)}
                        disabled={isReenabling}
                      >
                        {isReenabling ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : null}
                        {isReenabling ? "Re-enabling…" : "Re-enable"}
                      </Button>
                    ) : null}
                    <Button
                      size="sm"
                      className="flex-1 sm:flex-initial"
                      onClick={() => void handleQuickScan(source.id, source.display_name)}
                      disabled={isScanning}
                    >
                      {isScanning ? (
                        <Loader2 className="h-3.5 w-3.5 animate-spin" />
                      ) : (
                        <Play className="h-3.5 w-3.5" />
                      )}
                      {isScanning ? "Queuing…" : "Retry now"}
                    </Button>
                  </div>
                </div>
              );
            })}
          </CardContent>
        </Card>
      ) : null}

      {/* Core Pipeline Cards: Discovered Jobs + Applications Tracker */}
      <div className="grid gap-4 lg:grid-cols-2">
        <Card>
          <CardHeader className="flex flex-col gap-3 pb-3 sm:flex-row sm:items-start sm:justify-between">
            <div className="space-y-1">
              <CardTitle className="flex items-center gap-2 text-base">
                <Briefcase className="h-4 w-4 text-primary" />
                Discovered Jobs Pipeline
              </CardTitle>
              <CardDescription>
                Deduplicated open jobs classified by deterministic rules &amp; {agentName} AI.
              </CardDescription>
            </div>
            <div className="flex flex-wrap items-center gap-2 shrink-0">
              <Button asChild variant="outline" size="sm">
                <Link to="/filters">
                  <SlidersHorizontal className="h-3.5 w-3.5" />
                  Filters
                </Link>
              </Button>
              <Button asChild size="sm">
                <Link to="/jobs">
                  Browse jobs
                  <ArrowRight className="h-3.5 w-3.5" />
                </Link>
              </Button>
            </div>
          </CardHeader>
          <CardContent>
            {jobStatsQuery.isLoading ? (
              <Skeleton className="h-20 w-full" />
            ) : (
              <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-5">
                <Link
                  to="/jobs?decision=approved_by_fitpathy"
                  className="rounded-xl border border-agent-border/75 bg-agent-bg/45 p-3 text-center transition-colors hover:border-agent hover:bg-agent-bg/75"
                >
                  <p className="font-display text-xl font-extrabold tabular-nums text-agent">
                    {fitpathyCount}
                  </p>
                  <p className="mt-0.5 text-xs text-muted-foreground">{agentName}</p>
                </Link>
                <Link
                  to="/jobs?decision=relevant"
                  className="rounded-xl border border-border/80 bg-surface-subtle/50 p-3 text-center transition-colors hover:border-primary/40 hover:bg-surface-elevated"
                >
                  <p className="font-display text-xl font-extrabold tabular-nums text-status-success">
                    {relevantCount}
                  </p>
                  <p className="mt-0.5 text-xs text-muted-foreground">Relevant</p>
                </Link>
                <Link
                  to="/jobs?decision=needs_review"
                  className="rounded-xl border border-border/80 bg-surface-subtle/50 p-3 text-center transition-colors hover:border-primary/40 hover:bg-surface-elevated"
                >
                  <p className="font-display text-xl font-extrabold tabular-nums text-status-warning">
                    {reviewCount}
                  </p>
                  <p className="mt-0.5 text-xs text-muted-foreground">Review</p>
                </Link>
                <Link
                  to="/jobs?decision=rejected"
                  className="rounded-xl border border-border/80 bg-surface-subtle/50 p-3 text-center transition-colors hover:border-primary/40 hover:bg-surface-elevated"
                >
                  <p className="font-display text-xl font-extrabold tabular-nums text-status-danger">
                    {jobStatsQuery.data?.by_decision.rejected ?? 0}
                  </p>
                  <p className="mt-0.5 text-xs text-muted-foreground">Rejected</p>
                </Link>
                <div className="col-span-2 rounded-xl border border-border/80 bg-surface-subtle/50 p-3 text-center sm:col-span-1">
                  <p className="font-display text-xl font-extrabold tabular-nums text-foreground">
                    {newToday}
                  </p>
                  <p className="mt-0.5 text-xs text-muted-foreground">New 24h</p>
                </div>
              </div>
            )}
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="flex flex-col gap-3 pb-3 sm:flex-row sm:items-start sm:justify-between">
            <div className="space-y-1">
              <CardTitle className="flex items-center gap-2 text-base">
                <ClipboardList className="h-4 w-4 text-primary" />
                Applications Tracker
              </CardTitle>
              <CardDescription>
                Active job applications, interviews, and follow-up reminders.
              </CardDescription>
            </div>
            <Button asChild size="sm" className="shrink-0">
              <Link to="/applications">
                Open board
                <ArrowRight className="h-3.5 w-3.5" />
              </Link>
            </Button>
          </CardHeader>
          <CardContent>
            {appBoardQuery.isLoading ? (
              <Skeleton className="h-20 w-full" />
            ) : (
              <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4">
                <Link
                  to="/applications"
                  className="rounded-xl border border-border/80 bg-surface-subtle/50 p-3 text-center transition-colors hover:border-primary/40 hover:bg-surface-elevated"
                >
                  <p className="font-display text-xl font-extrabold tabular-nums text-status-warning">
                    {appCounts.preparing ?? 0}
                  </p>
                  <p className="mt-0.5 text-xs text-muted-foreground">Preparing</p>
                </Link>
                <Link
                  to="/applications"
                  className="rounded-xl border border-border/80 bg-surface-subtle/50 p-3 text-center transition-colors hover:border-primary/40 hover:bg-surface-elevated"
                >
                  <p className="font-display text-xl font-extrabold tabular-nums text-status-info">
                    {appCounts.applied ?? 0}
                  </p>
                  <p className="mt-0.5 text-xs text-muted-foreground">Applied</p>
                </Link>
                <Link
                  to="/applications"
                  className="rounded-xl border border-border/80 bg-surface-subtle/50 p-3 text-center transition-colors hover:border-primary/40 hover:bg-surface-elevated"
                >
                  <p className="font-display text-xl font-extrabold tabular-nums text-status-success">
                    {interviewCount}
                  </p>
                  <p className="mt-0.5 text-xs text-muted-foreground">Interviews</p>
                </Link>
                <div className="rounded-xl border border-border/80 bg-surface-subtle/50 p-3 text-center">
                  <p className="font-display text-xl font-extrabold tabular-nums text-foreground">
                    {overdueFollowUps}
                  </p>
                  <p className="mt-0.5 text-xs text-muted-foreground">Follow-ups</p>
                </div>
              </div>
            )}
          </CardContent>
        </Card>
      </div>

      {/* Discovery Engine Health Section */}
      <div className="space-y-4">
        <div className="flex items-center justify-between gap-2">
          <div>
            <h2 className="font-display text-base font-bold tracking-tight text-foreground">
              Discovery Engine &amp; ATS Health
            </h2>
            <p className="text-xs text-muted-foreground">
              Status of tracked ATS boards, scan schedules, and company directory.
            </p>
          </div>
          <Button asChild variant="ghost" size="sm">
            <Link to="/sources">
              Manage sources
              <ArrowRight className="h-3.5 w-3.5" />
            </Link>
          </Button>
        </div>

        <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5">
          <StatCard
            compact
            label="Total Sources"
            value={isSourcesLoading ? null : stats.totalSources}
            hint="Configured ATS feeds"
            icon={<Radar className="h-3.5 w-3.5" />}
            to="/sources"
          />
          <StatCard
            compact
            label="Enabled"
            value={isSourcesLoading ? null : stats.enabledCount}
            hint="Actively scheduled"
            icon={<CheckCircle2 className="h-3.5 w-3.5" />}
            tone="success"
            to="/sources?enabled=true"
          />
          <StatCard
            compact
            label="Degraded"
            value={isSourcesLoading ? null : stats.failingCount}
            hint="Consecutive failures > 0"
            icon={<AlertTriangle className="h-3.5 w-3.5" />}
            tone={stats.failingCount > 0 ? "warning" : "default"}
          />
          <StatCard
            compact
            label="Auto-paused"
            value={isSourcesLoading ? null : stats.autoPausedCount}
            hint="Paused after errors"
            icon={<PauseCircle className="h-3.5 w-3.5" />}
            tone={stats.autoPausedCount > 0 ? "danger" : "default"}
            to="/sources?enabled=false"
          />
          <StatCard
            compact
            label="Companies"
            value={isSourcesLoading ? null : (companiesQuery.data?.total ?? 0)}
            hint="Tracked organizations"
            icon={<Building2 className="h-3.5 w-3.5" />}
            to="/companies"
            className="col-span-2 sm:col-span-1"
          />
        </div>

        {/* Chart + Upcoming & Recent Scans */}
        <div className="grid gap-6 lg:grid-cols-2">
          <Card>
            <CardHeader>
              <CardTitle>Postings per Source</CardTitle>
              <CardDescription>
                Latest observed posting counts from successful scans.
              </CardDescription>
            </CardHeader>
            <CardContent>
              {isSourcesLoading ? (
                <Skeleton className="h-60 w-full" />
              ) : stats.chartData.length === 0 ? (
                <EmptyState
                  icon={<Radar className="h-5 w-5" />}
                  title="No scan data yet"
                  description="Add a supported ATS job board and trigger a scan to populate postings counts."
                  action={
                    <Button asChild size="sm">
                      <Link to="/sources/new">Add your first source</Link>
                    </Button>
                  }
                />
              ) : (
                <div className="h-64 w-full min-w-0">
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart
                      data={stats.chartData}
                      margin={{ top: 8, right: 8, left: -16, bottom: 12 }}
                    >
                      <CartesianGrid
                        strokeDasharray="3 3"
                        vertical={false}
                        stroke="var(--color-border)"
                      />
                      <XAxis
                        dataKey="name"
                        tick={{ fontSize: 11, fill: "var(--color-muted-foreground)" }}
                        interval={0}
                        angle={-20}
                        textAnchor="end"
                        height={52}
                        axisLine={{ stroke: "var(--color-border)" }}
                        tickLine={false}
                      />
                      <YAxis
                        allowDecimals={false}
                        tick={{ fontSize: 11, fill: "var(--color-muted-foreground)" }}
                        axisLine={false}
                        tickLine={false}
                      />
                      <Tooltip
                        cursor={{ fill: "var(--color-surface-subtle)", opacity: 0.6 }}
                        contentStyle={{
                          backgroundColor: "var(--color-card)",
                          border: "1px solid var(--color-border)",
                          borderRadius: "12px",
                          fontSize: "12px",
                          color: "var(--color-foreground)",
                        }}
                      />
                      <Bar
                        dataKey="postings"
                        fill="var(--color-primary)"
                        radius={[6, 6, 0, 0]}
                        maxBarSize={42}
                      />
                    </BarChart>
                  </ResponsiveContainer>
                </div>
              )}
            </CardContent>
          </Card>

          <div className="space-y-6">
            <Card>
              <CardHeader>
                <CardTitle className="flex items-center gap-2">
                  <CalendarClock className="h-4 w-4 text-primary" />
                  Upcoming Scans
                </CardTitle>
                <CardDescription>Next scheduled runs picked up by the worker.</CardDescription>
              </CardHeader>
              <CardContent>
                {isSourcesLoading ? (
                  <div className="space-y-2">
                    <Skeleton className="h-10 w-full" />
                    <Skeleton className="h-10 w-full" />
                  </div>
                ) : stats.upcoming.length === 0 ? (
                  <p className="text-sm text-muted-foreground">No enabled sources scheduled.</p>
                ) : (
                  <ul className="divide-y divide-border/75">
                    {stats.upcoming.map((s) => (
                      <li
                        key={s.id}
                        className="flex items-center justify-between gap-3 py-2.5 text-sm"
                      >
                        <div className="flex min-w-0 items-center gap-2">
                          <Link
                            to={`/sources/${s.id}`}
                            className="truncate font-medium hover:text-primary hover:underline"
                          >
                            {s.display_name}
                          </Link>
                          <ProviderBadge kind={s.provider_kind} />
                        </div>
                        <span
                          className="shrink-0 text-xs tabular-nums text-muted-foreground"
                          title={formatAbsoluteTime(s.next_scan_at)}
                        >
                          {formatRelativeTime(s.next_scan_at)}
                        </span>
                      </li>
                    ))}
                  </ul>
                )}
              </CardContent>
            </Card>

            <Card>
              <CardHeader>
                <CardTitle>Recently Scanned</CardTitle>
                <CardDescription>Latest successful ATS board checks.</CardDescription>
              </CardHeader>
              <CardContent>
                {isSourcesLoading ? (
                  <div className="space-y-2">
                    <Skeleton className="h-10 w-full" />
                    <Skeleton className="h-10 w-full" />
                  </div>
                ) : stats.recent.length === 0 ? (
                  <p className="text-sm text-muted-foreground">
                    No completed scans yet. Trigger a scan from Job Sources.
                  </p>
                ) : (
                  <ul className="divide-y divide-border/75">
                    {stats.recent.map((s) => (
                      <li
                        key={s.id}
                        className="flex items-center justify-between gap-3 py-2.5 text-sm"
                      >
                        <div className="flex min-w-0 items-center gap-2">
                          <Link
                            to={`/sources/${s.id}`}
                            className="truncate font-medium hover:text-primary hover:underline"
                          >
                            {s.display_name}
                          </Link>
                          <span className="shrink-0 font-mono text-xs tabular-nums text-muted-foreground">
                            {s.last_posting_count ?? 0} postings
                          </span>
                        </div>
                        <span
                          className="shrink-0 text-xs tabular-nums text-muted-foreground"
                          title={formatAbsoluteTime(s.last_success_at)}
                        >
                          {formatRelativeTime(s.last_success_at)}
                        </span>
                      </li>
                    ))}
                  </ul>
                )}
              </CardContent>
            </Card>
          </div>
        </div>
      </div>
    </div>
  );
}
