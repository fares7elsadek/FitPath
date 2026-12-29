import { useQueryClient } from "@tanstack/react-query";
import {
  AlertTriangle,
  ArrowRight,
  ArrowUpRight,
  Bookmark,
  Briefcase,
  CheckCircle2,
  ClipboardList,
  Loader2,
  MapPin,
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
import { useJobsQuery, useJobStatsQuery } from "@/api/queries/jobs";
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
import { CompanyLogo } from "@/components/common/CompanyLogo";
import { EmptyState } from "@/components/common/EmptyState";
import { ErrorState } from "@/components/common/ErrorState";
import { PageHeader } from "@/components/common/PageHeader";
import { SegmentedTabs } from "@/components/common/SegmentedTabs";
import { StatCard } from "@/components/common/StatCard";
import { ProviderBadge, SourceHealthBadge } from "@/components/common/StatusBadges";
import { Badge } from "@/components/ui/badge";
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
import { DecisionBadge, MatchScorePill } from "@/features/jobs/JobsPage";
import { toUiError } from "@/lib/errors";
import {
  formatAbsoluteTime,
  formatCompactRelativeTime,
  formatSalaryRange,
  isNewWithinHours,
} from "@/lib/format";
import { getSourceHealth } from "@/lib/source-health";
import { cn } from "@/lib/utils";

type ScanActivityTab = "upcoming" | "recent";

export function DashboardPage() {
  const queryClient = useQueryClient();
  const sourcesQuery = useSourcesQuery({ page: 1, size: 100 }, { refetchInterval: 30_000 });
  const companiesQuery = useCompaniesQuery({ page: 1, size: 1 });
  const jobStatsQuery = useJobStatsQuery({ refetchInterval: 30_000 });
  const recentJobsQuery = useJobsQuery({ page: 1, size: 6, status: "open", sort: "newest" });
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
    void recentJobsQuery.refetch();
    void appBoardQuery.refetch();
    void queryClient.invalidateQueries({ queryKey: filterKeys.aiStatus() });
  }

  const isSourcesLoading = sourcesQuery.isLoading || companiesQuery.isLoading;
  const isAnyFetching =
    sourcesQuery.isFetching ||
    jobStatsQuery.isFetching ||
    appBoardQuery.isFetching ||
    recentJobsQuery.isFetching;
  const hasAnyError =
    sourcesQuery.isError || jobStatsQuery.isError || appBoardQuery.isError;

  const totalOpenJobs = jobStatsQuery.data?.total_open ?? 0;
  const fitpathyCount = jobStatsQuery.data?.by_decision.approved_by_fitpathy ?? 0;
  const relevantCount = jobStatsQuery.data?.by_decision.relevant ?? 0;
  const reviewCount = jobStatsQuery.data?.by_decision.needs_review ?? 0;
  const rejectedCount = jobStatsQuery.data?.by_decision.rejected ?? 0;
  const newToday = jobStatsQuery.data?.new_today ?? 0;
  const newWeek = jobStatsQuery.data?.new_last_7_days ?? 0;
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
  const totalActiveApps = appBoardQuery.data?.total_active ?? 0;
  const totalAppsInFunnel = Math.max(1, preparingCount + appliedCount + interviewCount + offersCount);

  const aiStatus = fitpathy.aiStatus;
  const agentName = fitpathy.agentName;
  const agentPending = fitpathy.pendingJobs;
  const agentQuotaPct = fitpathy.quotaPct;

  const recentJobs = recentJobsQuery.data?.items ?? [];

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
      barClass: "bg-status-info",
      to: "/jobs?decision=relevant",
    },
    {
      label: "Needs review",
      count: reviewCount,
      pct: Math.round((reviewCount / totalClassified) * 100),
      barClass: "bg-status-warning",
      to: "/jobs?decision=needs_review",
    },
    {
      label: "Rejected",
      count: rejectedCount,
      pct: Math.round((rejectedCount / totalClassified) * 100),
      barClass: "bg-muted-foreground/35",
      to: "/jobs?decision=rejected",
    },
  ];

  const applicationRows = [
    {
      label: "Saved / preparing",
      count: preparingCount,
      pct: Math.round((preparingCount / totalAppsInFunnel) * 100),
      barClass: "bg-status-warning",
    },
    {
      label: "Applied",
      count: appliedCount,
      pct: Math.round((appliedCount / totalAppsInFunnel) * 100),
      barClass: "bg-status-info",
    },
    {
      label: "Interviews",
      count: interviewCount,
      pct: Math.round((interviewCount / totalAppsInFunnel) * 100),
      barClass: "bg-brand",
    },
    {
      label: "Offers & hired",
      count: offersCount,
      pct: Math.round((offersCount / totalAppsInFunnel) * 100),
      barClass: "bg-status-success",
    },
  ];

  return (
    <div className="space-y-6">
      <PageHeader
        title="Dashboard"
        description="Real-time job discovery pulse, Fitpathy AI evaluations, and ATS sync health"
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
            <Button asChild variant="brand" size="sm">
              <Link to="/sources/new">
                <Plus className="h-4 w-4" strokeWidth={2} />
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

      {/* Compact High-Density Developer KPI Strip */}
      <section
        aria-label="Job search highlights"
        className="grid grid-cols-2 gap-3 lg:grid-cols-5"
      >
        <StatCard
          icon={<Briefcase className="h-3.5 w-3.5" strokeWidth={1.5} />}
          label="Discovered jobs"
          value={jobStatsQuery.isLoading ? null : jobStatsQuery.isError ? "—" : totalOpenJobs}
          hint={
            jobStatsQuery.isError
              ? "Failed to load"
              : `+${newToday.toLocaleString()} today · ${newWeek.toLocaleString()} in 7d`
          }
          to="/jobs?decision=all"
        />
        <StatCard
          icon={<CheckCircle2 className="h-3.5 w-3.5 text-status-info" strokeWidth={1.5} />}
          label="Matching rules"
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
              : `${reviewCount} awaiting review`
          }
          to="/jobs?decision=relevant"
        />
        <StatCard
          tone={fitpathyCount > 0 ? "agent" : "default"}
          label="High relevance"
          value={jobStatsQuery.isLoading ? null : jobStatsQuery.isError ? "—" : fitpathyCount}
          hint={
            jobStatsQuery.isError
              ? "Failed to load"
              : `Verified by ${agentName}`
          }
          to="/jobs?decision=approved_by_fitpathy"
        />
        <StatCard
          icon={<Bookmark className="h-3.5 w-3.5 text-status-warning" strokeWidth={1.5} />}
          label="Saved"
          value={appBoardQuery.isLoading ? null : appBoardQuery.isError ? "—" : preparingCount}
          hint={appBoardQuery.isError ? "Failed to load" : `${totalActiveApps} active in tracker`}
          to="/applications"
        />
        <StatCard
          icon={<ClipboardList className="h-3.5 w-3.5 text-brand" strokeWidth={1.5} />}
          label="In progress"
          value={
            appBoardQuery.isLoading
              ? null
              : appBoardQuery.isError
                ? "—"
                : appliedCount + interviewCount + offersCount
          }
          hint={
            appBoardQuery.isError
              ? "Failed to load"
              : overdueFollowUps > 0
                ? `${overdueFollowUps} follow-up${overdueFollowUps === 1 ? "" : "s"} due`
                : `${interviewCount} interviews · ${offersCount} offers`
          }
          tone={overdueFollowUps > 0 ? "danger" : "default"}
          to="/applications"
          className="col-span-2 lg:col-span-1"
        />
      </section>

      {/* Latest AI Evaluation Activity Strip */}
      {aiStatus ? (
        <Card className={cn(fitpathy.isRunning && "border-agent-border")}>
          <CardContent className="p-5 space-y-3">
            <div className="flex flex-col gap-3.5 lg:flex-row lg:items-center lg:justify-between">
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
                    <h2 className="text-sm font-semibold text-foreground">
                      {agentName} AI evaluation
                    </h2>
                    <FitpathyStatusBadge runner={fitpathy} />
                    {aiStatus.model_id ? (
                      <span className="rounded-[6px] border border-border bg-surface-subtle px-1.5 py-0.5 font-mono text-[11px] text-foreground-secondary">
                        {aiStatus.model_id}
                      </span>
                    ) : null}
                  </div>
                  <p className="text-xs leading-5 text-muted-foreground">
                    {!aiStatus.enabled
                      ? "Configure an AI model in Job Filters to score incoming postings against your background"
                      : fitpathy.isRunning
                        ? fitpathy.statusMessage
                        : agentPending > 0
                          ? `${fitpathy.statusMessage} · ${fitpathyCount} high-relevance matches verified`
                          : `${fitpathyCount} open job${fitpathyCount === 1 ? "" : "s"} approved across ${stats.enabledCount} synced ATS source${stats.enabledCount === 1 ? "" : "s"}`}
                  </p>
                  {aiStatus.enabled && aiStatus.daily_batch_limit > 0 ? (
                    <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5 pt-0.5 text-xs text-muted-foreground">
                      <div className="flex items-center gap-2">
                        <span>Daily quota</span>
                        <div className="h-1.5 w-24 overflow-hidden rounded-full bg-surface-subtle">
                          <div
                            className="h-full w-full bg-agent transition-transform duration-300 origin-left"
                            style={{
                              transform: `scaleX(${aiStatus.batches_used_today > 0 ? Math.max(0.06, agentQuotaPct / 100) : 0})`,
                            }}
                          />
                        </div>
                        <span className="font-mono tabular-nums text-foreground-secondary">
                          {aiStatus.batches_used_today}/{aiStatus.daily_batch_limit}
                        </span>
                      </div>
                      <span className="rounded-[5px] border border-border bg-surface-subtle px-1.5 py-0.5 font-mono text-[11px] tabular-nums text-muted-foreground">
                        Batch {aiStatus.batch_size}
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
                    className="h-full w-full bg-agent transition-transform duration-300 origin-left"
                    style={{
                      transform: `scaleX(${(fitpathy.progressPct && fitpathy.progressPct > 0 ? Math.max(6, fitpathy.progressPct) : 16) / 100})`,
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

      {/* Needs Attention — only shown when source failures exist */}
      {!isSourcesLoading && stats.needsAttention.length > 0 ? (
        <Card className="overflow-hidden border-border">
          <CardHeader className="border-b border-border pb-4">
            <CardTitle className="flex items-center gap-2 text-foreground">
              <AlertTriangle className="h-4 w-4 shrink-0 text-status-warning" strokeWidth={1.5} />
              Sources needing attention ({stats.needsAttention.length})
            </CardTitle>
            <CardDescription>
              Sources with recent scan errors or auto-paused after repeated failures
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-2.5 pt-4">
            {stats.needsAttention.map((source) => {
              const health = getSourceHealth(source);
              const isScanning = scanningSourceIds.has(source.id);
              const isReenabling = reenablingSourceIds.has(source.id);
              return (
                <div
                  key={source.id}
                  className="flex flex-col gap-3 overflow-hidden rounded-[10px] border border-border bg-surface-subtle p-3.5 sm:flex-row sm:items-center sm:justify-between"
                >
                  <div className="min-w-0 flex-1 space-y-1">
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
                      <p className="line-clamp-2 text-xs leading-5 text-muted-foreground break-words [overflow-wrap:anywhere]">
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

      {/* Recent Job Discoveries — daily.dev compact card strip */}
      <section aria-label="Recent job discoveries" className="space-y-3">
        <div className="flex items-center justify-between gap-2">
          <div>
            <h2 className="text-[15px] font-semibold tracking-[-0.015em] text-foreground">
              Recent job discoveries
            </h2>
            <p className="text-xs text-muted-foreground">
              Newest open postings synced across your active ATS feeds
            </p>
          </div>
          <Button asChild variant="ghost" size="sm">
            <Link to="/jobs">
              Open full feed
              <ArrowRight className="h-3.5 w-3.5" strokeWidth={1.5} />
            </Link>
          </Button>
        </div>

        {recentJobsQuery.isLoading ? (
          <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
            <Skeleton className="h-36 w-full rounded-[14px]" />
            <Skeleton className="h-36 w-full rounded-[14px]" />
            <Skeleton className="h-36 w-full rounded-[14px]" />
          </div>
        ) : recentJobs.length === 0 ? (
          <EmptyState
            icon={<Briefcase className="h-4 w-4" strokeWidth={1.5} />}
            title="No discovered jobs yet"
            description="Add company ATS feeds or trigger a scan to populate your developer job discovery feed."
            action={
              <Button asChild variant="brand" size="sm">
                <Link to="/sources/new">Add your first ATS source</Link>
              </Button>
            }
          />
        ) : (
          <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
            {recentJobs.map((job) => {
              const salary = formatSalaryRange(
                job.salary_min,
                job.salary_max,
                job.salary_currency,
                job.salary_interval,
              );
              const isNew = isNewWithinHours(job.first_seen_at, 24);
              const loc =
                job.locations_raw?.[0]?.raw && typeof job.locations_raw[0].raw === "string"
                  ? job.locations_raw[0].raw
                  : job.countries.join(", ") || "Location unspecified";

              return (
                <Link
                  key={job.id}
                  to={`/jobs/${job.id}`}
                  className="fp-surface-interactive group flex flex-col justify-between gap-3 rounded-[14px] border border-border bg-card p-4 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                >
                  <div className="space-y-2.5">
                    <div className="flex items-start justify-between gap-2">
                      <div className="flex min-w-0 items-center gap-2.5">
                        <CompanyLogo
                          name={job.company_name ?? "Company"}
                          logoUrl={job.company_logo_url}
                          size="sm"
                        />
                        <div className="min-w-0">
                          <p className="truncate text-xs font-medium text-foreground-secondary">
                            {job.company_name ?? "Unknown company"}
                          </p>
                          <p
                            className="font-mono text-[11px] tabular-nums text-muted-foreground"
                            title={formatAbsoluteTime(job.first_seen_at)}
                          >
                            {formatCompactRelativeTime(job.first_seen_at)}
                          </p>
                        </div>
                      </div>
                      <div className="flex shrink-0 items-center gap-1.5">
                        {isNew ? <Badge variant="default">New</Badge> : null}
                        <ArrowUpRight
                          strokeWidth={1.5}
                          className="h-3.5 w-3.5 text-muted-foreground transition-colors duration-150 group-hover:text-brand"
                        />
                      </div>
                    </div>

                    <h3 className="line-clamp-2 text-sm font-semibold leading-5 text-foreground group-hover:text-brand">
                      {job.title}
                    </h3>

                    <div className="flex flex-wrap items-center gap-1.5">
                      <DecisionBadge
                        decision={job.filter_decision}
                        hasOverride={job.has_override}
                        aiEvaluation={job.ai_evaluation}
                      />
                      {job.ai_evaluation &&
                      !(
                        job.filter_decision === "rejected" &&
                        !job.has_override &&
                        job.ai_evaluation.decision === "rejected"
                      ) ? (
                        <MatchScorePill
                          percentage={job.ai_evaluation.match_percentage}
                          agentName={job.ai_evaluation.agent_name}
                        />
                      ) : null}
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border pt-2.5 text-xs text-muted-foreground">
                    <span className="inline-flex min-w-0 items-center gap-1 truncate">
                      <MapPin className="h-3 w-3 shrink-0" strokeWidth={1.5} />
                      <span className="truncate">{loc}</span>
                    </span>
                    <span className="flex shrink-0 items-center gap-1.5 font-mono text-[11px]">
                      {job.work_mode ? (
                        <span className="capitalize text-foreground-secondary">{job.work_mode}</span>
                      ) : null}
                      {salary ? <span className="text-agent">{salary}</span> : null}
                    </span>
                  </div>
                </Link>
              );
            })}
          </div>
        )}
      </section>

      {/* Main Asymmetric Data Row: Source Volume Chart (8 cols) + Pipeline Breakdown (4 cols) */}
      <div className="grid gap-5 lg:grid-cols-12">
        <Card className="lg:col-span-8 flex flex-col">
          <CardHeader className="flex flex-row items-start justify-between gap-4 border-b border-border pb-4">
            <div className="space-y-0.5">
              <CardTitle>Postings by source</CardTitle>
              <CardDescription>
                Open role inventory synced from highest-volume ATS boards
              </CardDescription>
            </div>
            <Button asChild variant="ghost" size="sm" className="shrink-0">
              <Link to="/sources">
                All sources
                <ArrowRight className="h-3.5 w-3.5" strokeWidth={1.5} />
              </Link>
            </Button>
          </CardHeader>
          <CardContent className="flex-1 pt-5">
            {isSourcesLoading ? (
              <Skeleton className="h-64 w-full" />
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
                  <Button asChild variant="brand" size="sm">
                    <Link to="/sources/new">Add your first source</Link>
                  </Button>
                }
              />
            ) : (
              <div className="h-64 w-full min-w-0">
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
                      height={30}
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
                      cursor={{ fill: "var(--color-surface-elevated)", opacity: 0.45 }}
                      formatter={(value: number) => [`${value} postings`, "Observed"]}
                      labelFormatter={(_label, payload) =>
                        String(payload?.[0]?.payload?.fullName ?? _label)
                      }
                      contentStyle={{
                        backgroundColor: "var(--color-popover)",
                        border: "1px solid var(--color-input)",
                        borderRadius: "10px",
                        fontSize: "12px",
                        color: "var(--color-popover-foreground)",
                      }}
                    />
                    <Bar dataKey="postings" radius={[6, 6, 0, 0]} maxBarSize={34}>
                      {stats.chartData.map((entry, index) => (
                        <Cell
                          key={entry.fullName}
                          fill={
                            index === 0
                              ? "var(--color-brand)"
                              : "color-mix(in oklab, var(--color-foreground-secondary) 32%, transparent)"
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

        {/* Ranked Breakdown List (4 cols) */}
        <Card className="lg:col-span-4 flex flex-col justify-between">
          <div>
            <CardHeader className="flex flex-row items-center justify-between gap-2 border-b border-border pb-4">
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
            <CardContent className="space-y-4 pt-4">
              {jobStatsQuery.isLoading ? (
                <div className="space-y-3">
                  <Skeleton className="h-6 w-full" />
                  <Skeleton className="h-6 w-full" />
                  <Skeleton className="h-6 w-full" />
                </div>
              ) : (
                <div className="space-y-2.5">
                  {pipelineRows.map((row) => (
                    <Link
                      key={row.label}
                      to={row.to}
                      className="group block space-y-1.5 rounded-[8px] p-1.5 -mx-1.5 transition-colors duration-150 hover:bg-surface-elevated"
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
                <div className="mb-2.5 flex items-center justify-between gap-2">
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
                  <div className="space-y-2">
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

      {/* Lower Row: Scan Activity (7 cols) + Source Synchronization Status (5 cols) */}
      <div className="grid gap-5 lg:grid-cols-12">
        <Card className="lg:col-span-7">
          <CardHeader className="flex flex-col gap-3 border-b border-border pb-4 sm:flex-row sm:items-center sm:justify-between">
            <div className="space-y-0.5">
              <CardTitle>Scan activity</CardTitle>
              <CardDescription>Scheduled worker runs and recent ATS checks</CardDescription>
            </div>
            <SegmentedTabs<ScanActivityTab>
              variant="pill"
              ariaLabel="Scan activity view"
              value={scanTab}
              onChange={setScanTab}
              items={[
                { id: "upcoming", label: "Upcoming", count: stats.upcoming.length },
                { id: "recent", label: "Recent", count: stats.recent.length },
              ]}
            />
          </CardHeader>
          <CardContent className="pt-2">
            {isSourcesLoading ? (
              <div className="space-y-2.5 pt-2">
                <Skeleton className="h-9 w-full" />
                <Skeleton className="h-9 w-full" />
                <Skeleton className="h-9 w-full" />
              </div>
            ) : scanTab === "upcoming" ? (
              stats.upcoming.length === 0 ? (
                <p className="py-5 text-sm text-muted-foreground">No enabled sources scheduled</p>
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
              <p className="py-5 text-sm text-muted-foreground">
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
          <CardHeader className="flex flex-row items-center justify-between gap-2 border-b border-border pb-4">
            <div className="space-y-0.5">
              <CardTitle>Source synchronization</CardTitle>
              <CardDescription>Tracked ATS connectors and organizations</CardDescription>
            </div>
            <Button asChild variant="ghost" size="sm">
              <Link to="/filters">
                Filters
                <ArrowRight className="h-3.5 w-3.5" strokeWidth={1.5} />
              </Link>
            </Button>
          </CardHeader>
          <CardContent className="pt-2">
            {isSourcesLoading ? (
              <div className="space-y-3 pt-2">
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
