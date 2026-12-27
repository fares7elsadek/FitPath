import {
  AlertTriangle,
  ArrowRight,
  Briefcase,
  Building2,
  CalendarClock,
  CheckCircle2,
  ClipboardList,
  Clock,
  PauseCircle,
  Play,
  Plus,
  Radar,
  RefreshCw,
  SlidersHorizontal,
} from "lucide-react";
import { useMemo } from "react";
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
import { toUiError } from "@/lib/errors";
import { formatAbsoluteTime, formatRelativeTime } from "@/lib/format";
import { getSourceHealth } from "@/lib/source-health";

export function DashboardPage() {
  const sourcesQuery = useSourcesQuery(
    { page: 1, size: 100 },
    { refetchInterval: 30_000 },
  );
  const companiesQuery = useCompaniesQuery({ page: 1, size: 1 });
  const jobStatsQuery = useJobStatsQuery({ refetchInterval: 30_000 });
  const appBoardQuery = useApplicationsBoardQuery(false, { refetchInterval: 30_000 });
  const triggerScan = useTriggerScanMutation();
  const updateSource = useUpdateSourceMutation();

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
        (a, b) =>
          new Date(a.next_scan_at!).getTime() - new Date(b.next_scan_at!).getTime(),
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
    try {
      const res = await triggerScan.mutateAsync(sourceId);
      if (res.enqueued) {
        toast.success(`Scan queued for ${name}`);
      } else {
        toast.info(`Scan already queued for ${name}`);
      }
    } catch (err) {
      toast.error(toUiError(err).message);
    }
  }

  async function handleReenable(sourceId: string, name: string) {
    try {
      await updateSource.mutateAsync({ sourceId, body: { enabled: true } });
      toast.success(`Re-enabled ${name} and reset failure count`);
    } catch (err) {
      toast.error(toUiError(err).message);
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

  return (
    <div className="space-y-6">
      <PageHeader
        title="Dashboard"
        description="Your job search momentum, active applications, and ATS discovery health."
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

      {/* Primary Job Search Momentum KPIs */}
      <section aria-label="Job search highlights" className="grid grid-cols-2 gap-3 sm:gap-4 lg:grid-cols-4">
        <StatCard
          label="Relevant Jobs"
          value={jobStatsQuery.isLoading ? null : fitpathyCount + relevantCount}
          hint={
            fitpathyCount > 0
              ? `${fitpathyCount} approved by Fitpathy`
              : `${newToday} discovered in 24h`
          }
          icon={<Briefcase className="h-4 w-4" />}
          tone="primary"
          to={fitpathyCount > 0 ? "/jobs?decision=approved_by_fitpathy" : "/jobs?decision=relevant"}
        />
        <StatCard
          label="Needs Review"
          value={jobStatsQuery.isLoading ? null : reviewCount}
          hint="Manual check suggested"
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
              return (
                <div
                  key={source.id}
                  className="flex flex-col gap-3 rounded-lg border border-border/80 bg-card p-3.5 sm:flex-row sm:items-center sm:justify-between"
                >
                  <div className="min-w-0 space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <Link
                        to={`/sources/${source.id}`}
                        className="font-medium hover:text-primary hover:underline"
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
                        disabled={updateSource.isPending}
                      >
                        Re-enable
                      </Button>
                    ) : null}
                    <Button
                      size="sm"
                      className="flex-1 sm:flex-initial"
                      onClick={() => void handleQuickScan(source.id, source.display_name)}
                      disabled={triggerScan.isPending}
                    >
                      <Play className="h-3.5 w-3.5" />
                      Retry now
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
                Deduplicated open jobs classified by your filter rules.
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
                  className="rounded-lg border border-primary/30 bg-primary/5 p-3 text-center transition-colors hover:border-primary/60 hover:bg-primary/10"
                >
                  <p className="font-display text-xl font-bold tabular-nums text-primary">
                    {fitpathyCount}
                  </p>
                  <p className="mt-0.5 text-xs text-muted-foreground">Fitpathy</p>
                </Link>
                <Link
                  to="/jobs?decision=relevant"
                  className="rounded-lg border border-border/80 bg-surface-subtle/50 p-3 text-center transition-colors hover:border-primary/40 hover:bg-accent/40"
                >
                  <p className="font-display text-xl font-bold tabular-nums text-status-success">
                    {relevantCount}
                  </p>
                  <p className="mt-0.5 text-xs text-muted-foreground">Relevant</p>
                </Link>
                <Link
                  to="/jobs?decision=needs_review"
                  className="rounded-lg border border-border/80 bg-surface-subtle/50 p-3 text-center transition-colors hover:border-primary/40 hover:bg-accent/40"
                >
                  <p className="font-display text-xl font-bold tabular-nums text-status-warning">
                    {reviewCount}
                  </p>
                  <p className="mt-0.5 text-xs text-muted-foreground">Review</p>
                </Link>
                <Link
                  to="/jobs?decision=rejected"
                  className="rounded-lg border border-border/80 bg-surface-subtle/50 p-3 text-center transition-colors hover:border-primary/40 hover:bg-accent/40"
                >
                  <p className="font-display text-xl font-bold tabular-nums text-status-danger">
                    {jobStatsQuery.data?.by_decision.rejected ?? 0}
                  </p>
                  <p className="mt-0.5 text-xs text-muted-foreground">Rejected</p>
                </Link>
                <div className="col-span-2 rounded-lg border border-border/80 bg-surface-subtle/50 p-3 text-center sm:col-span-1">
                  <p className="font-display text-xl font-bold tabular-nums text-foreground">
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
                  className="rounded-lg border border-border/80 bg-surface-subtle/50 p-3 text-center transition-colors hover:border-primary/40 hover:bg-accent/40"
                >
                  <p className="font-display text-xl font-bold tabular-nums text-status-warning">
                    {appCounts.preparing ?? 0}
                  </p>
                  <p className="mt-0.5 text-xs text-muted-foreground">Preparing</p>
                </Link>
                <Link
                  to="/applications"
                  className="rounded-lg border border-border/80 bg-surface-subtle/50 p-3 text-center transition-colors hover:border-primary/40 hover:bg-accent/40"
                >
                  <p className="font-display text-xl font-bold tabular-nums text-status-info">
                    {appCounts.applied ?? 0}
                  </p>
                  <p className="mt-0.5 text-xs text-muted-foreground">Applied</p>
                </Link>
                <Link
                  to="/applications"
                  className="rounded-lg border border-border/80 bg-surface-subtle/50 p-3 text-center transition-colors hover:border-primary/40 hover:bg-accent/40"
                >
                  <p className="font-display text-xl font-bold tabular-nums text-status-success">
                    {interviewCount}
                  </p>
                  <p className="mt-0.5 text-xs text-muted-foreground">Interviews</p>
                </Link>
                <div className="rounded-lg border border-border/80 bg-surface-subtle/50 p-3 text-center">
                  <p className="font-display text-xl font-bold tabular-nums text-foreground">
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
            <h2 className="font-display text-base font-semibold tracking-tight text-foreground">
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
                          borderRadius: "10px",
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
                          <span className="shrink-0 text-xs tabular-nums text-muted-foreground">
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
