import {
  AlertTriangle,
  Briefcase,
  Building2,
  CalendarClock,
  CheckCircle2,
  ClipboardList,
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
import { PageHeader } from "@/components/common/PageHeader";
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
        name: s.display_name.length > 16 ? `${s.display_name.slice(0, 15)}…` : s.display_name,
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

  const isLoading = sourcesQuery.isLoading || companiesQuery.isLoading;

  return (
    <div className="space-y-6">
      <PageHeader
        title="Dashboard"
        description="Overview of job source discovery, worker health, and tracked companies."
        actions={
          <>
            <Button
              variant="outline"
              size="sm"
              onClick={() => {
                void sourcesQuery.refetch();
                void companiesQuery.refetch();
                void jobStatsQuery.refetch();
                void appBoardQuery.refetch();
              }}
              disabled={sourcesQuery.isFetching}
            >
              <RefreshCw
                className={`h-4 w-4 ${sourcesQuery.isFetching ? "animate-spin" : ""}`}
              />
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

      {/* KPI Cards */}
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-5">
        <KpiCard
          title="Total Sources"
          value={isLoading ? null : stats.totalSources}
          icon={<Radar className="h-4 w-4 text-muted-foreground" />}
          hint="Configured ATS feeds"
        />
        <KpiCard
          title="Enabled"
          value={isLoading ? null : stats.enabledCount}
          icon={<CheckCircle2 className="h-4 w-4 text-emerald-500" />}
          hint="Actively scheduled"
        />
        <KpiCard
          title="Degraded"
          value={isLoading ? null : stats.failingCount}
          icon={<AlertTriangle className="h-4 w-4 text-amber-500" />}
          hint="Consecutive failures > 0"
        />
        <KpiCard
          title="Auto-paused"
          value={isLoading ? null : stats.autoPausedCount}
          icon={<PauseCircle className="h-4 w-4 text-red-500" />}
          hint="Paused after repeated errors"
        />
        <KpiCard
          title="Companies"
          value={isLoading ? null : (companiesQuery.data?.total ?? 0)}
          icon={<Building2 className="h-4 w-4 text-muted-foreground" />}
          hint="Tracked organizations"
        />
      </div>

      {/* Needs attention */}
      {!isLoading && stats.needsAttention.length > 0 ? (
        <Card className="border-amber-500/30">
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <AlertTriangle className="h-4 w-4 text-amber-500" />
              Needs Attention ({stats.needsAttention.length})
            </CardTitle>
            <CardDescription>
              Sources with recent failures or auto-paused by the failure backoff guard.
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-3">
            {stats.needsAttention.map((source) => {
              const health = getSourceHealth(source);
              return (
                <div
                  key={source.id}
                  className="flex flex-col gap-3 rounded-md border border-border p-3 sm:flex-row sm:items-center sm:justify-between"
                >
                  <div className="min-w-0 space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <Link
                        to={`/sources/${source.id}`}
                        className="font-medium hover:underline"
                      >
                        {source.display_name}
                      </Link>
                      <ProviderBadge kind={source.provider_kind} />
                      <SourceHealthBadge source={source} />
                    </div>
                    {source.last_error ? (
                      <p className="truncate text-xs text-muted-foreground">
                        {source.last_error}
                      </p>
                    ) : null}
                  </div>
                  <div className="flex shrink-0 items-center gap-2">
                    {health.kind === "paused" ? (
                      <Button
                        size="sm"
                        variant="outline"
                        onClick={() => void handleReenable(source.id, source.display_name)}
                        disabled={updateSource.isPending}
                      >
                        Re-enable
                      </Button>
                    ) : null}
                    <Button
                      size="sm"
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

      {/* Main grid: Postings chart + Upcoming / Recent */}
      <div className="grid gap-6 lg:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle>Postings per Source</CardTitle>
            <CardDescription>
              Latest observed posting counts from successful scans.
            </CardDescription>
          </CardHeader>
          <CardContent>
            {isLoading ? (
              <Skeleton className="h-60 w-full" />
            ) : stats.chartData.length === 0 ? (
              <EmptyState
                icon={<Radar className="h-5 w-5" />}
                title="No scan data yet"
                description="Add a Greenhouse, Lever, or Ashby board and trigger a scan to populate postings counts."
                action={
                  <Button asChild size="sm">
                    <Link to="/sources/new">Add your first source</Link>
                  </Button>
                }
              />
            ) : (
              <div className="h-64 w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart
                    data={stats.chartData}
                    margin={{ top: 8, right: 8, left: -16, bottom: 8 }}
                  >
                    <CartesianGrid strokeDasharray="3 3" stroke="var(--color-border)" />
                    <XAxis
                      dataKey="name"
                      tick={{ fontSize: 12, fill: "var(--color-muted-foreground)" }}
                      interval={0}
                      angle={-15}
                      textAnchor="end"
                      height={50}
                    />
                    <YAxis
                      allowDecimals={false}
                      tick={{ fontSize: 12, fill: "var(--color-muted-foreground)" }}
                    />
                    <Tooltip
                      contentStyle={{
                        backgroundColor: "var(--color-card)",
                        border: "1px solid var(--color-border)",
                        borderRadius: "8px",
                        fontSize: "12px",
                      }}
                    />
                    <Bar
                      dataKey="postings"
                      fill="var(--color-primary)"
                      radius={[4, 4, 0, 0]}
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
                <CalendarClock className="h-4 w-4 text-muted-foreground" />
                Upcoming Scans
              </CardTitle>
              <CardDescription>Next scheduled runs picked up by the worker.</CardDescription>
            </CardHeader>
            <CardContent>
              {isLoading ? (
                <div className="space-y-2">
                  <Skeleton className="h-9 w-full" />
                  <Skeleton className="h-9 w-full" />
                </div>
              ) : stats.upcoming.length === 0 ? (
                <p className="text-sm text-muted-foreground">No enabled sources scheduled.</p>
              ) : (
                <ul className="divide-y divide-border">
                  {stats.upcoming.map((s) => (
                    <li
                      key={s.id}
                      className="flex items-center justify-between gap-2 py-2.5 text-sm"
                    >
                      <div className="flex min-w-0 items-center gap-2">
                        <Link
                          to={`/sources/${s.id}`}
                          className="truncate font-medium hover:underline"
                        >
                          {s.display_name}
                        </Link>
                        <ProviderBadge kind={s.provider_kind} />
                      </div>
                      <span
                        className="shrink-0 text-xs text-muted-foreground"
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
              {isLoading ? (
                <div className="space-y-2">
                  <Skeleton className="h-9 w-full" />
                  <Skeleton className="h-9 w-full" />
                </div>
              ) : stats.recent.length === 0 ? (
                <p className="text-sm text-muted-foreground">
                  No completed scans yet. Trigger a scan from Job Sources.
                </p>
              ) : (
                <ul className="divide-y divide-border">
                  {stats.recent.map((s) => (
                    <li
                      key={s.id}
                      className="flex items-center justify-between gap-2 py-2.5 text-sm"
                    >
                      <div className="flex min-w-0 items-center gap-2">
                        <Link
                          to={`/sources/${s.id}`}
                          className="truncate font-medium hover:underline"
                        >
                          {s.display_name}
                        </Link>
                        <span className="text-xs text-muted-foreground">
                          {s.last_posting_count ?? 0} postings
                        </span>
                      </div>
                      <span
                        className="shrink-0 text-xs text-muted-foreground"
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

      {/* Discovered Jobs Pipeline Summary */}
      <div className="grid gap-4 md:grid-cols-2">
        <Card>
          <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-3">
            <div>
              <CardTitle className="flex items-center gap-2 text-base">
                <Briefcase className="h-4 w-4 text-primary" />
                Discovered Jobs Pipeline
              </CardTitle>
              <CardDescription>
                Deduplicated open jobs classified by your filter rules.
              </CardDescription>
            </div>
            <div className="flex items-center gap-2">
              <Button asChild variant="outline" size="sm">
                <Link to="/filters">
                  <SlidersHorizontal className="h-3.5 w-3.5" />
                  Filters
                </Link>
              </Button>
              <Button asChild size="sm">
                <Link to="/jobs">Browse jobs</Link>
              </Button>
            </div>
          </CardHeader>
          <CardContent>
            {jobStatsQuery.isLoading ? (
              <Skeleton className="h-16 w-full" />
            ) : (
              <div className="grid grid-cols-4 gap-3 text-center">
                <Link
                  to="/jobs?decision=relevant"
                  className="rounded-md border border-border p-2.5 transition-colors hover:bg-accent/50"
                >
                  <p className="text-xl font-semibold text-emerald-500">
                    {jobStatsQuery.data?.by_decision.relevant ?? 0}
                  </p>
                  <p className="text-xs text-muted-foreground">Relevant</p>
                </Link>
                <Link
                  to="/jobs?decision=needs_review"
                  className="rounded-md border border-border p-2.5 transition-colors hover:bg-accent/50"
                >
                  <p className="text-xl font-semibold text-amber-500">
                    {jobStatsQuery.data?.by_decision.needs_review ?? 0}
                  </p>
                  <p className="text-xs text-muted-foreground">Review</p>
                </Link>
                <Link
                  to="/jobs?decision=rejected"
                  className="rounded-md border border-border p-2.5 transition-colors hover:bg-accent/50"
                >
                  <p className="text-xl font-semibold text-red-500">
                    {jobStatsQuery.data?.by_decision.rejected ?? 0}
                  </p>
                  <p className="text-xs text-muted-foreground">Rejected</p>
                </Link>
                <div className="rounded-md border border-border p-2.5">
                  <p className="text-xl font-semibold">
                    {jobStatsQuery.data?.new_today ?? 0}
                  </p>
                  <p className="text-xs text-muted-foreground">New 24h</p>
                </div>
              </div>
            )}
          </CardContent>
        </Card>
        <Card>
          <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-3">
            <div>
              <CardTitle className="flex items-center gap-2 text-base">
                <ClipboardList className="h-4 w-4 text-primary" />
                Applications Tracker
              </CardTitle>
              <CardDescription>
                Active job applications, interviews, and follow-up reminders.
              </CardDescription>
            </div>
            <Button asChild size="sm">
              <Link to="/applications">Open board</Link>
            </Button>
          </CardHeader>
          <CardContent>
            {appBoardQuery.isLoading ? (
              <Skeleton className="h-16 w-full" />
            ) : (
              <div className="grid grid-cols-4 gap-3 text-center">
                <Link
                  to="/applications"
                  className="rounded-md border border-border p-2.5 transition-colors hover:bg-accent/50"
                >
                  <p className="text-xl font-semibold text-amber-500">
                    {appBoardQuery.data?.counts_by_status.preparing ?? 0}
                  </p>
                  <p className="text-xs text-muted-foreground">Preparing</p>
                </Link>
                <Link
                  to="/applications"
                  className="rounded-md border border-border p-2.5 transition-colors hover:bg-accent/50"
                >
                  <p className="text-xl font-semibold text-sky-500">
                    {appBoardQuery.data?.counts_by_status.applied ?? 0}
                  </p>
                  <p className="text-xs text-muted-foreground">Applied</p>
                </Link>
                <Link
                  to="/applications"
                  className="rounded-md border border-border p-2.5 transition-colors hover:bg-accent/50"
                >
                  <p className="text-xl font-semibold text-emerald-500">
                    {(appBoardQuery.data?.counts_by_status.interview ?? 0) +
                      (appBoardQuery.data?.counts_by_status.final_interview ?? 0) +
                      (appBoardQuery.data?.counts_by_status.screening ?? 0)}
                  </p>
                  <p className="text-xs text-muted-foreground">Interviews</p>
                </Link>
                <div className="rounded-md border border-border p-2.5">
                  <p className="text-xl font-semibold">
                    {appBoardQuery.data?.overdue_follow_ups ?? 0}
                  </p>
                  <p className="text-xs text-muted-foreground">Follow-ups</p>
                </div>
              </div>
            )}
          </CardContent>
        </Card>
      </div>
    </div>
  );
}

function KpiCard({
  title,
  value,
  icon,
  hint,
}: {
  title: string;
  value: number | null;
  icon: React.ReactNode;
  hint: string;
}) {
  return (
    <Card>
      <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
        <CardTitle className="text-xs font-medium uppercase tracking-wider text-muted-foreground">
          {title}
        </CardTitle>
        {icon}
      </CardHeader>
      <CardContent>
        {value === null ? (
          <Skeleton className="h-8 w-14" />
        ) : (
          <div className="text-2xl font-semibold tracking-tight">{value}</div>
        )}
        <p className="mt-1 text-xs text-muted-foreground">{hint}</p>
      </CardContent>
    </Card>
  );
}
