import { useQueryClient } from "@tanstack/react-query";
import {
  AlertTriangle,
  ArrowRight,
  Loader2,
  Play,
  Plus,
  Radar,
  RefreshCw,
  SlidersHorizontal,
} from "lucide-react";
import { useMemo, useState } from "react";
import { Link } from "react-router-dom";
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { toast } from "sonner";

import { useApplicationsBoardQuery } from "@/api/queries/applications";
import { useCompaniesQuery } from "@/api/queries/companies";
import { filterKeys } from "@/api/queries/filters";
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
import { formatAbsoluteTime, formatCompactRelativeTime } from "@/lib/format";
import { getSourceHealth } from "@/lib/source-health";
import { cn } from "@/lib/utils";

type ScanActivityTab = "upcoming" | "recent";

export function DashboardPage() {
  const queryClient = useQueryClient();
  const sourcesQuery = useSourcesQuery({ page: 1, size: 100 }, { refetchInterval: 30_000 });
  const companiesQuery = useCompaniesQuery({ page: 1, size: 1 });
  const jobStatsQuery = useJobStatsQuery({ refetchInterval: 30_000 });
  const appBoardQuery = useApplicationsBoardQuery(false, { refetchInterval: 30_000 });
  const fitpathy = useFitpathyRunner();

  const triggerScan = useTriggerScanMutation();
  const updateSource = useUpdateSourceMutation();

  const [scanningSourceIds, setScanningSourceIds] = useState<Set<string>>(() => new Set());
  const [reenablingSourceIds, setReenablingSourceIds] = useState<Set<string>>(() => new Set());
  const [scanTab, setScanTab] = useState<ScanActivityTab>("upcoming");

  const stats = useMemo(() => {
    const items = sourcesQuery.data?.items ?? [];
    const totalSources = sourcesQuery.data?.total ?? 0;
    const enabledCount = items.filter((s) => s.enabled).length;
    const failing = items.filter((s) => s.enabled && s.consecutive_failures > 0);
    const autoPaused = items.filter((s) => !s.enabled && Boolean(s.last_error));
    const needsAttention = [...autoPaused, ...failing];

    const upcoming = [...items]
      .filter((s) => s.enabled && s.next_scan_at)
      .sort((a, b) => new Date(a.next_scan_at!).getTime() - new Date(b.next_scan_at!).getTime())
      .slice(0, 6);

    const recent = [...items]
      .filter((s) => s.last_success_at)
      .sort(
        (a, b) =>
          new Date(b.last_success_at!).getTime() - new Date(a.last_success_at!).getTime(),
      )
      .slice(0, 6);

    const chartData = items
      .filter((s) => (s.last_posting_count ?? 0) > 0)
      .sort((a, b) => (b.last_posting_count ?? 0) - (a.last_posting_count ?? 0))
      .slice(0, 10)
      .map((s) => ({
        name: s.display_name.length > 11 ? `${s.display_name.slice(0, 10)}…` : s.display_name,
        fullName: s.display_name,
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
    if (scanningSourceIds.has(sourceId)) return;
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
    if (reenablingSourceIds.has(sourceId)) return;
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
    void queryClient.invalidateQueries({ queryKey: filterKeys.aiStatus() });
  }

  const isSourcesLoading = sourcesQuery.isLoading || companiesQuery.isLoading;
  const isAnyFetching =
    sourcesQuery.isFetching || jobStatsQuery.isFetching || appBoardQuery.isFetching;
  const hasAnyError =
    sourcesQuery.isError || jobStatsQuery.isError || appBoardQuery.isError;

  const fitpathyCount = jobStatsQuery.data?.by_decision.approved_by_fitpathy ?? 0;
  const relevantCount = jobStatsQuery.data?.by_decision.relevant ?? 0;
  const reviewCount = jobStatsQuery.data?.by_decision.needs_review ?? 0;
  const rejectedCount = jobStatsQuery.data?.by_decision.rejected ?? 0;
  const newToday = jobStatsQuery.data?.new_today ?? 0;
  const totalClassified = Math.max(1, fitpathyCount + relevantCount + reviewCount + rejectedCount);

  const appCounts = appBoardQuery.data?.counts_by_status ?? {};
  const preparingCount = appCounts.preparing ?? 0;
  const appliedCount = appCounts.applied ?? 0;
  const interviewCount =
    (appCounts.screening ?? 0) +
    (appCounts.assessment ?? 0) +
    (appCounts.interview ?? 0) +
    (appCounts.final_interview ?? 0);
  const offersCount = (appCounts.offer ?? 0) + (appCounts.hired ?? 0);
  const overdueFollowUps = appBoardQuery.data?.overdue_follow_ups ?? 0;
  const totalAppsInFunnel = Math.max(1, preparingCount + appliedCount + interviewCount + offersCount);

  const aiStatus = fitpathy.aiStatus;
  const agentName = fitpathy.agentName;
  const agentPending = fitpathy.pendingJobs;
  const agentQuotaPct = fitpathy.quotaPct;

  const pipelineRows = [
    {
      label: `Approved by ${agentName}`,
      count: fitpathyCount,
      pct: Math.round((fitpathyCount / totalClassified) * 100),
      barClass: "bg-agent",
      to: "/jobs?decision=approved_by_fitpathy",
    },
    {
      label: "Relevant",
      count: relevantCount,
      pct: Math.round((relevantCount / totalClassified) * 100),
      barClass: "bg-foreground/70",
      to: "/jobs?decision=relevant",
    },
    {
      label: "Needs review",
      count: reviewCount,
      pct: Math.round((reviewCount / totalClassified) * 100),
      barClass: "bg-muted-foreground/55",
      to: "/jobs?decision=needs_review",
    },
    {
      label: "Rejected",
      count: rejectedCount,
      pct: Math.round((rejectedCount / totalClassified) * 100),
      barClass: "bg-muted-foreground/30",
      to: "/jobs?decision=rejected",
    },
  ];

  const applicationRows = [
    {
      label: "Preparing",
      count: preparingCount,
      pct: Math.round((preparingCount / totalAppsInFunnel) * 100),
      barClass: "bg-muted-foreground/40",
    },
    {
      label: "Applied",
      count: appliedCount,
      pct: Math.round((appliedCount / totalAppsInFunnel) * 100),
      barClass: "bg-muted-foreground/65",
    },
    {
      label: "Interviews",
      count: interviewCount,
      pct: Math.round((interviewCount / totalAppsInFunnel) * 100),
      barClass: "bg-foreground/75",
    },
    {
      label: "Offers & hired",
      count: offersCount,
      pct: Math.round((offersCount / totalAppsInFunnel) * 100),
      barClass: "bg-brand",
    },
  ];

  return (
    <div className="space-y-6">
      <PageHeader
        title="Dashboard"
        description="Job discovery, Fitpathy evaluations, and ATS scan health"
        actions={
          <>
            <Button
              variant="outline"
              size="sm"
              onClick={handleRefreshAll}
              disabled={isAnyFetching}
            >
              <RefreshCw
                strokeWidth={1.5}
                className={cn("h-4 w-4", isAnyFetching && "animate-spin")}
              />
              Refresh
            </Button>
            <Button asChild size="sm">
              <Link to="/sources/new">
                <Plus className="h-4 w-4" strokeWidth={1.5} />
                Add source
              </Link>
            </Button>
          </>
        }
      />

      {hasAnyError ? (
        <ErrorState
          title="Some dashboard metrics could not be loaded"
          description="One or more API requests failed. Retry to refresh the latest counts."
          onRetry={handleRefreshAll}
        />
      ) : null}

      {/* Primary KPI Row — clean numbers only, 4 equal cards */}
      <section
        aria-label="Job search highlights"
        className="grid grid-cols-2 gap-3 sm:gap-4 lg:grid-cols-4"
      >
        <StatCard
          label="Relevant jobs"
          value={
            jobStatsQuery.isLoading
              ? null
              : jobStatsQuery.isError
                ? "—"
                : fitpathyCount + relevantCount
          }
          hint={
            jobStatsQuery.isError
              ? "Failed to load"
              : fitpathyCount > 0
                ? `${fitpathyCount} by ${agentName} · ${newToday} new today`
                : `${newToday} new in 24h`
          }
          tone={fitpathyCount > 0 ? "agent" : "default"}
          to={fitpathyCount > 0 ? "/jobs?decision=approved_by_fitpathy" : "/jobs?decision=relevant"}
        />
        <StatCard
          label="Needs review"
          value={jobStatsQuery.isLoading ? null : jobStatsQuery.isError ? "—" : reviewCount}
          hint={jobStatsQuery.isError ? "Failed to load" : "Awaiting triage"}
          tone={reviewCount > 0 ? "warning" : "default"}
          to="/jobs?decision=needs_review"
        />
        <StatCard
          label="Active applications"
          value={
            appBoardQuery.isLoading
              ? null
              : appBoardQuery.isError
                ? "—"
                : (appBoardQuery.data?.total_active ?? 0)
          }
          hint={appBoardQuery.isError ? "Failed to load" : `${interviewCount} in interview stages`}
          to="/applications"
        />
        <StatCard
          label="Follow-ups due"
          value={appBoardQuery.isLoading ? null : appBoardQuery.isError ? "—" : overdueFollowUps}
          hint={
            appBoardQuery.isError
              ? "Failed to load"
              : overdueFollowUps > 0
                ? "Action needed today"
                : "All caught up"
          }
          tone={overdueFollowUps > 0 ? "danger" : "default"}
          to="/applications"
        />
      </section>

      {/* Fitpathy Status Bar — restrained, operational */}
      {aiStatus ? (
        <Card className={cn(fitpathy.isRunning && "border-agent-border")}>
          <CardContent className="p-4 sm:p-5 space-y-3">
            <div className="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
              <div className="flex items-start gap-3 min-w-0">
                <FitpathyAvatar
                  size="md"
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
                    <h2 className="text-sm font-medium text-foreground">{agentName} evaluation</h2>
                    <FitpathyStatusBadge runner={fitpathy} />
                    {aiStatus.model_id ? (
                      <span className="rounded-md border border-border bg-surface-subtle px-1.5 py-0.5 font-mono text-xs text-muted-foreground">
                        {aiStatus.model_id}
                      </span>
                    ) : null}
                  </div>
                  <p className="text-[13px] leading-5 text-muted-foreground">
                    {!aiStatus.enabled
                      ? "Enable Fitpathy in Job Filters to score discovered roles against your background"
                      : fitpathy.isRunning
                        ? fitpathy.statusMessage
                        : agentPending > 0
                          ? `${fitpathy.statusMessage} · ${fitpathyCount} approved so far`
                          : `${fitpathyCount} open job${fitpathyCount === 1 ? "" : "s"} approved across ${stats.enabledCount} active ATS source${stats.enabledCount === 1 ? "" : "s"}`}
                  </p>
                  {aiStatus.enabled && aiStatus.daily_batch_limit > 0 ? (
                    <div className="flex flex-wrap items-center gap-3 pt-0.5 text-xs text-muted-foreground">
                      <div className="flex items-center gap-2">
                        <span>Daily quota</span>
                        <div className="h-1 w-20 overflow-hidden rounded-full bg-surface-subtle">
                          <div
                            className="h-full rounded-full bg-agent transition-[width] duration-300"
                            style={{ width: `${agentQuotaPct}%` }}
                          />
                        </div>
                        <span className="font-mono tabular-nums text-foreground-secondary">
                          {aiStatus.batches_used_today}/{aiStatus.daily_batch_limit}
                        </span>
                      </div>
                      <span className="text-border">·</span>
                      <span className="font-mono tabular-nums">Batch {aiStatus.batch_size}</span>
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
                        <ArrowRight className="h-3.5 w-3.5" strokeWidth={1.5} />
                      </Link>
                    </Button>
                  </>
                ) : (
                  <Button asChild variant="outline" size="sm">
                    <Link to="/filters">
                      <SlidersHorizontal className="h-3.5 w-3.5" strokeWidth={1.5} />
                      Configure {agentName}
                    </Link>
                  </Button>
                )}
              </div>
            </div>

            {fitpathy.isRunning ? (
              <div className="space-y-1.5 border-t border-border pt-3">
                <div
                  className="h-1.5 w-full overflow-hidden rounded-full bg-surface-subtle"
                  role="progressbar"
                  aria-label={`${agentName} evaluation progress`}
                  aria-valuenow={fitpathy.progressPct ?? 0}
                  aria-valuemin={0}
                  aria-valuemax={100}
                >
                  <div
                    className="h-full rounded-full bg-agent transition-[width] duration-300"
                    style={{
                      width: `${fitpathy.progressPct && fitpathy.progressPct > 0 ? Math.max(6, fitpathy.progressPct) : 16}%`,
                    }}
                  />
                </div>
                <div className="flex items-center justify-between text-xs text-muted-foreground">
                  <span>Polling every 3s as batches commit</span>
                  <span className="font-mono tabular-nums text-agent">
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

      {/* Needs Attention — only shown when failures exist */}
      {!isSourcesLoading && stats.needsAttention.length > 0 ? (
        <Card className="border-status-warning-border">
          <CardHeader className="pb-3">
            <CardTitle className="flex items-center gap-2 text-status-warning">
              <AlertTriangle className="h-4 w-4 shrink-0" strokeWidth={1.5} />
              Sources needing attention ({stats.needsAttention.length})
            </CardTitle>
            <CardDescription>
              Sources with recent scan errors or auto-paused after repeated failures
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-2">
            {stats.needsAttention.map((source) => {
              const health = getSourceHealth(source);
              const isScanning = scanningSourceIds.has(source.id);
              const isReenabling = reenablingSourceIds.has(source.id);
              return (
                <div
                  key={source.id}
                  className="flex flex-col gap-3 rounded-lg border border-border bg-surface-subtle/40 p-3 sm:flex-row sm:items-center sm:justify-between"
                >
                  <div className="min-w-0 space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <Link
                        to={`/sources/${source.id}`}
                        className="text-sm font-medium text-foreground hover:text-brand hover:underline"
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
                        <Play className="h-3.5 w-3.5" strokeWidth={1.5} />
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

      {/* Main Asymmetric Data Row: Primary Chart (8 cols) + Ranked Pipeline Breakdown (4 cols) */}
      <div className="grid gap-6 lg:grid-cols-12">
        <Card className="lg:col-span-8 flex flex-col">
          <CardHeader className="flex flex-row items-start justify-between gap-4">
            <div className="space-y-1">
              <CardTitle>Postings by source</CardTitle>
              <CardDescription>
                Latest open posting counts from top active ATS boards
              </CardDescription>
            </div>
            <Button asChild variant="ghost" size="sm" className="shrink-0">
              <Link to="/sources">
                All sources
                <ArrowRight className="h-3.5 w-3.5" strokeWidth={1.5} />
              </Link>
            </Button>
          </CardHeader>
          <CardContent className="flex-1">
            {isSourcesLoading ? (
              <Skeleton className="h-72 w-full" />
            ) : sourcesQuery.isError ? (
              <p className="py-12 text-center text-sm text-muted-foreground">
                Unable to load posting counts right now
              </p>
            ) : stats.chartData.length === 0 ? (
              <EmptyState
                icon={<Radar className="h-4 w-4" strokeWidth={1.5} />}
                title="No scan data yet"
                description="Add an ATS job board and run a scan to populate posting counts."
                action={
                  <Button asChild size="sm">
                    <Link to="/sources/new">Add your first source</Link>
                  </Button>
                }
              />
            ) : (
              <div className="h-72 w-full min-w-0">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart
                    data={stats.chartData}
                    margin={{ top: 8, right: 8, left: -12, bottom: 4 }}
                  >
                    <CartesianGrid
                      strokeDasharray="2 4"
                      vertical={false}
                      stroke="var(--color-border)"
                    />
                    <XAxis
                      dataKey="name"
                      tick={{
                        fontSize: 11,
                        fill: "var(--color-muted-foreground)",
                        fontFamily: "var(--font-mono)",
                      }}
                      interval="preserveStartEnd"
                      height={32}
                      tickMargin={8}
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
                      cursor={{ fill: "var(--color-surface-subtle)", opacity: 0.55 }}
                      formatter={(value: number) => [`${value} postings`, "Observed"]}
                      labelFormatter={(_label, payload) =>
                        String(payload?.[0]?.payload?.fullName ?? _label)
                      }
                      contentStyle={{
                        backgroundColor: "var(--color-popover)",
                        border: "1px solid var(--color-input)",
                        borderRadius: "8px",
                        fontSize: "12px",
                        color: "var(--color-popover-foreground)",
                        boxShadow: "0 8px 24px rgba(0, 0, 0, 0.16)",
                      }}
                    />
                    <Bar dataKey="postings" radius={[4, 4, 0, 0]} maxBarSize={36}>
                      {stats.chartData.map((entry, index) => (
                        <Cell
                          key={entry.fullName}
                          fill={
                            index === 0
                              ? "var(--color-brand)"
                              : "color-mix(in oklab, var(--color-muted-foreground) 38%, transparent)"
                          }
                        />
                      ))}
                    </Bar>
                  </BarChart>
                </ResponsiveContainer>
              </div>
            )}
          </CardContent>
        </Card>

        {/* Ranked Breakdown List (4 cols) — Jobs + Applications funnel */}
        <Card className="lg:col-span-4 flex flex-col justify-between">
          <div>
            <CardHeader className="flex flex-row items-center justify-between gap-2 pb-3">
              <div className="space-y-0.5">
                <CardTitle>Pipeline breakdown</CardTitle>
                <CardDescription>Open jobs &amp; active applications</CardDescription>
              </div>
              <Button asChild variant="ghost" size="sm">
                <Link to="/jobs">
                  Jobs
                  <ArrowRight className="h-3.5 w-3.5" strokeWidth={1.5} />
                </Link>
              </Button>
            </CardHeader>
            <CardContent className="space-y-5">
              {jobStatsQuery.isLoading ? (
                <div className="space-y-3">
                  <Skeleton className="h-6 w-full" />
                  <Skeleton className="h-6 w-full" />
                  <Skeleton className="h-6 w-full" />
                </div>
              ) : (
                <div className="space-y-3">
                  {pipelineRows.map((row) => (
                    <Link
                      key={row.label}
                      to={row.to}
                      className="group block space-y-1.5 rounded-lg p-1 -mx-1 transition-colors duration-150 hover:bg-surface-subtle"
                    >
                      <div className="flex items-center justify-between gap-2 text-xs">
                        <span className="text-foreground-secondary group-hover:text-foreground">
                          {row.label}
                        </span>
                        <span className="font-mono tabular-nums text-foreground">
                          {row.count}
                        </span>
                      </div>
                      <div className="h-1.5 w-full overflow-hidden rounded-full bg-surface-subtle">
                        <div
                          className={cn("h-full rounded-full", row.barClass)}
                          style={{ width: `${row.count > 0 ? Math.max(4, row.pct) : 0}%` }}
                        />
                      </div>
                    </Link>
                  ))}
                </div>
              )}

              <div className="border-t border-border pt-4">
                <div className="mb-3 flex items-center justify-between gap-2">
                  <span className="text-xs font-medium text-muted-foreground">Applications</span>
                  <Link
                    to="/applications"
                    className="text-xs font-medium text-brand hover:underline"
                  >
                    Open board
                  </Link>
                </div>
                {appBoardQuery.isLoading ? (
                  <div className="space-y-2.5">
                    <Skeleton className="h-5 w-full" />
                    <Skeleton className="h-5 w-full" />
                  </div>
                ) : (
                  <div className="space-y-2.5">
                    {applicationRows.map((row) => (
                      <div key={row.label} className="space-y-1">
                        <div className="flex items-center justify-between gap-2 text-xs">
                          <span className="text-foreground-secondary">{row.label}</span>
                          <span className="font-mono tabular-nums text-foreground">
                            {row.count}
                          </span>
                        </div>
                        <div className="h-1 w-full overflow-hidden rounded-full bg-surface-subtle">
                          <div
                            className={cn("h-full rounded-full", row.barClass)}
                            style={{ width: `${row.count > 0 ? Math.max(4, row.pct) : 0}%` }}
                          />
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </CardContent>
          </div>
        </Card>
      </div>

      {/* Lower Row: Scan Activity (7 cols) + Discovery Engine Health (5 cols) */}
      <div className="grid gap-6 lg:grid-cols-12">
        <Card className="lg:col-span-7">
          <CardHeader className="flex flex-col gap-3 pb-3 sm:flex-row sm:items-center sm:justify-between">
            <div className="space-y-0.5">
              <CardTitle>Scan activity</CardTitle>
              <CardDescription>Scheduled worker runs and recent ATS checks</CardDescription>
            </div>
            <div
              role="tablist"
              aria-label="Scan activity view"
              className="inline-flex shrink-0 self-start rounded-lg border border-border bg-surface-subtle/60 p-0.5 sm:self-auto"
            >
              <button
                type="button"
                role="tab"
                aria-selected={scanTab === "upcoming"}
                onClick={() => setScanTab("upcoming")}
                className={cn(
                  "h-7 whitespace-nowrap rounded-md px-2.5 text-xs transition-colors duration-150 cursor-pointer",
                  scanTab === "upcoming"
                    ? "fp-nav-active font-medium text-foreground"
                    : "text-muted-foreground hover:text-foreground",
                )}
              >
                Upcoming ({stats.upcoming.length})
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={scanTab === "recent"}
                onClick={() => setScanTab("recent")}
                className={cn(
                  "h-7 whitespace-nowrap rounded-md px-2.5 text-xs transition-colors duration-150 cursor-pointer",
                  scanTab === "recent"
                    ? "fp-nav-active font-medium text-foreground"
                    : "text-muted-foreground hover:text-foreground",
                )}
              >
                Recent ({stats.recent.length})
              </button>
            </div>
          </CardHeader>
          <CardContent>
            {isSourcesLoading ? (
              <div className="space-y-2.5">
                <Skeleton className="h-9 w-full" />
                <Skeleton className="h-9 w-full" />
                <Skeleton className="h-9 w-full" />
              </div>
            ) : scanTab === "upcoming" ? (
              stats.upcoming.length === 0 ? (
                <p className="py-4 text-sm text-muted-foreground">No enabled sources scheduled</p>
              ) : (
                <ul className="divide-y divide-border">
                  {stats.upcoming.map((s) => (
                    <li
                      key={s.id}
                      className="flex items-center justify-between gap-3 py-2.5 text-sm"
                    >
                      <div className="flex min-w-0 items-center gap-2">
                        <Link
                          to={`/sources/${s.id}`}
                          className="truncate font-medium text-foreground hover:text-brand hover:underline"
                        >
                          {s.display_name}
                        </Link>
                        <ProviderBadge kind={s.provider_kind} />
                      </div>
                      <span
                        className="shrink-0 font-mono text-xs tabular-nums text-muted-foreground"
                        title={formatAbsoluteTime(s.next_scan_at)}
                      >
                        {formatCompactRelativeTime(s.next_scan_at)}
                      </span>
                    </li>
                  ))}
                </ul>
              )
            ) : stats.recent.length === 0 ? (
              <p className="py-4 text-sm text-muted-foreground">
                No completed scans yet. Trigger a scan from Job Sources.
              </p>
            ) : (
              <ul className="divide-y divide-border">
                {stats.recent.map((s) => (
                  <li
                    key={s.id}
                    className="flex items-center justify-between gap-3 py-2.5 text-sm"
                  >
                    <div className="flex min-w-0 items-center gap-2">
                      <Link
                        to={`/sources/${s.id}`}
                        className="truncate font-medium text-foreground hover:text-brand hover:underline"
                      >
                        {s.display_name}
                      </Link>
                      <span className="shrink-0 font-mono text-xs tabular-nums text-muted-foreground">
                        {s.last_posting_count ?? 0} postings
                      </span>
                    </div>
                    <span
                      className="shrink-0 font-mono text-xs tabular-nums text-muted-foreground"
                      title={formatAbsoluteTime(s.last_success_at)}
                    >
                      {formatCompactRelativeTime(s.last_success_at)}
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </CardContent>
        </Card>

        <Card className="lg:col-span-5">
          <CardHeader className="flex flex-row items-center justify-between gap-2 pb-3">
            <div className="space-y-0.5">
              <CardTitle>Discovery engine</CardTitle>
              <CardDescription>Tracked ATS boards and organizations</CardDescription>
            </div>
            <Button asChild variant="ghost" size="sm">
              <Link to="/filters">
                Filters
                <ArrowRight className="h-3.5 w-3.5" strokeWidth={1.5} />
              </Link>
            </Button>
          </CardHeader>
          <CardContent>
            {isSourcesLoading ? (
              <div className="space-y-3">
                <Skeleton className="h-8 w-full" />
                <Skeleton className="h-8 w-full" />
                <Skeleton className="h-8 w-full" />
              </div>
            ) : (
              <dl className="divide-y divide-border text-sm">
                <div className="flex items-center justify-between py-2.5">
                  <dt className="text-foreground-secondary">Configured sources</dt>
                  <dd>
                    <Link
                      to="/sources"
                      className="font-mono font-medium tabular-nums text-foreground hover:text-brand hover:underline"
                    >
                      {stats.totalSources}
                    </Link>
                  </dd>
                </div>
                <div className="flex items-center justify-between py-2.5">
                  <dt className="text-foreground-secondary">Active &amp; scheduled</dt>
                  <dd>
                    <Link
                      to="/sources?enabled=true"
                      className="font-mono font-medium tabular-nums text-status-success hover:underline"
                    >
                      {stats.enabledCount}
                    </Link>
                  </dd>
                </div>
                <div className="flex items-center justify-between py-2.5">
                  <dt className="text-foreground-secondary">Degraded</dt>
                  <dd
                    className={cn(
                      "font-mono font-medium tabular-nums",
                      stats.failingCount > 0 ? "text-status-warning" : "text-muted-foreground",
                    )}
                  >
                    {stats.failingCount}
                  </dd>
                </div>
                <div className="flex items-center justify-between py-2.5">
                  <dt className="text-foreground-secondary">Auto-paused</dt>
                  <dd>
                    <Link
                      to="/sources?enabled=false"
                      className={cn(
                        "font-mono font-medium tabular-nums hover:underline",
                        stats.autoPausedCount > 0
                          ? "text-status-danger"
                          : "text-muted-foreground",
                      )}
                    >
                      {stats.autoPausedCount}
                    </Link>
                  </dd>
                </div>
                <div className="flex items-center justify-between py-2.5">
                  <dt className="text-foreground-secondary">Tracked companies</dt>
                  <dd>
                    <Link
                      to="/companies"
                      className="font-mono font-medium tabular-nums text-foreground hover:text-brand hover:underline"
                    >
                      {companiesQuery.data?.total ?? 0}
                    </Link>
                  </dd>
                </div>
              </dl>
            )}
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
