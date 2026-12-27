import {
  ArrowUpRight,
  Briefcase,
  Layers,
  Loader2,
  MapPin,
  Search,
  Send,
  SlidersHorizontal,
  ThumbsDown,
  Trash2,
  X,
} from "lucide-react";
import { useEffect, useMemo, useState, type MouseEvent } from "react";
import { Link, useNavigate, useSearchParams } from "react-router-dom";
import { toast } from "sonner";

import { useStartApplicationFromJobMutation } from "@/api/queries/applications";
import { useAIStatusQuery, useTriggerAIEvaluateMutation } from "@/api/queries/filters";
import {
  useBulkSetJobOverrideMutation,
  useDeleteJobOverrideMutation,
  useDeleteRejectedJobsMutation,
  useJobsQuery,
  useJobStatsQuery,
  useSetJobOverrideMutation,
} from "@/api/queries/jobs";
import type { FilterDecision, JobAIEvaluation, JobStatus, JobSummary } from "@/api/types";
import { FitpathyAvatar } from "@/components/brand/FitpathyAvatar";
import { CompanyLogo } from "@/components/common/CompanyLogo";
import { ConfirmDialog } from "@/components/common/ConfirmDialog";
import { EmptyState } from "@/components/common/EmptyState";
import { ErrorState } from "@/components/common/ErrorState";
import { PageHeader } from "@/components/common/PageHeader";
import { PaginationBar } from "@/components/common/PaginationBar";
import { SegmentedTabs } from "@/components/common/SegmentedTabs";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Select } from "@/components/ui/select";
import { Skeleton } from "@/components/ui/skeleton";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { ApplicationStatusBadge } from "@/features/applications/ApplicationsPage";
import { toUiError } from "@/lib/errors";
import { formatAbsoluteTime, formatRelativeTime } from "@/lib/format";
import { useIsCompactViewport } from "@/lib/use-media-query";

type DecisionTab = "approved_by_fitpathy" | "relevant" | "needs_review" | "rejected" | "all";

const DECISION_TABS: Array<{ id: DecisionTab; label: string }> = [
  { id: "approved_by_fitpathy", label: "Approved by Fitpathy" },
  { id: "relevant", label: "Relevant" },
  { id: "needs_review", label: "Needs Review" },
  { id: "rejected", label: "Rejected" },
  { id: "all", label: "All" },
];

const REJECTION_RULE_OPTIONS = [
  { value: "", label: "All rejection reasons" },
  { value: "fitpathy", label: "Rejected by Fitpathy AI" },
  { value: "role_relevance", label: "Role relevance" },
  { value: "seniority", label: "Seniority" },
  { value: "employment_type", label: "Employment type" },
  { value: "location_and_work_mode", label: "Location / Visa / Remote scope" },
  { value: "experience", label: "Experience years" },
  { value: "tech_stack", label: "Tech stack" },
  { value: "spoken_language", label: "Spoken language" },
];

export function MatchScorePill({
  percentage,
  agentName = "Fitpathy",
}: {
  percentage: number;
  agentName?: string;
}) {
  const variant =
    percentage >= 80
      ? "success"
      : percentage >= 65
        ? "fitpathy"
        : percentage >= 50
          ? "warning"
          : "muted";
  return (
    <Badge
      variant={variant}
      className="font-mono tabular-nums text-[11px]"
      aria-label={`${agentName} match score ${percentage}%`}
    >
      {percentage}% match
    </Badge>
  );
}

export function DecisionBadge({
  decision,
  hasOverride,
  aiEvaluation,
}: {
  decision: FilterDecision;
  hasOverride?: boolean;
  aiEvaluation?: JobAIEvaluation | null;
}) {
  if (decision === "approved_by_fitpathy") {
    const agent = aiEvaluation?.agent_name || "Fitpathy";
    return (
      <Badge variant="fitpathy">
        <FitpathyAvatar size="xs" state="active" />
        Approved by {agent}
        {hasOverride ? " (Manual)" : ""}
      </Badge>
    );
  }

  if (decision === "rejected" && !hasOverride && aiEvaluation?.decision === "rejected") {
    const agent = aiEvaluation.agent_name || "Fitpathy";
    return (
      <Badge variant="danger">
        <FitpathyAvatar size="xs" state="idle" />
        Rejected by {agent} · {aiEvaluation.match_percentage}%
      </Badge>
    );
  }

  const styles: Record<FilterDecision, "fitpathy" | "success" | "warning" | "danger" | "muted"> = {
    approved_by_fitpathy: "fitpathy",
    relevant: "success",
    needs_review: "warning",
    rejected: "danger",
    pending: "muted",
  };
  const labels: Record<FilterDecision, string> = {
    approved_by_fitpathy: "Approved by Fitpathy",
    relevant: "Relevant",
    needs_review: "Needs Review",
    rejected: "Rejected",
    pending: "Pending",
  };
  return (
    <Badge variant={styles[decision]}>
      {labels[decision]}
      {hasOverride ? " (Manual)" : ""}
    </Badge>
  );
}

function formatLocationSummary(job: JobSummary): string {
  if (job.locations_raw && job.locations_raw.length > 0) {
    const names = job.locations_raw
      .map((l) => (typeof l.raw === "string" ? l.raw : ""))
      .filter(Boolean);
    if (names.length > 0) {
      return names.slice(0, 2).join(" · ") + (names.length > 2 ? ` +${names.length - 2}` : "");
    }
  }
  if (job.countries.length > 0) {
    return job.countries.join(", ");
  }
  return "—";
}

function getSignalHint(job: JobSummary): string | null {
  if (job.ai_evaluation?.reason && !job.has_override) {
    return job.ai_evaluation.reason;
  }
  const rejectRules = job.rule_results.filter((r) => r.outcome === "reject");
  if (rejectRules.length > 0) {
    return rejectRules.map((r) => r.rule.replace(/_/g, " ")).join(", ");
  }
  const unknownRules = job.rule_results.filter((r) => r.outcome === "unknown");
  if (unknownRules.length > 0 && job.filter_decision === "needs_review") {
    return `Check: ${unknownRules.map((r) => r.rule.replace(/_/g, " ")).join(", ")}`;
  }
  return null;
}

export function JobsPage() {
  const navigate = useNavigate();
  // Use card layout below lg (< 1024px) so narrow/tablet viewports never force horizontal table scrolling
  const isCompact = useIsCompactViewport();
  const [searchParams, setSearchParams] = useSearchParams();

  const tab = (searchParams.get("decision") as DecisionTab) || "relevant";
  const page = Math.max(1, Number(searchParams.get("page") || "1") || 1);
  const statusParam = (searchParams.get("status") as JobStatus) || "open";
  const workModeParam = searchParams.get("work_mode") || "";
  const rejectedByParam = searchParams.get("rejected_by") || "";
  const sortParam =
    (searchParams.get("sort") as "newest" | "match" | "company" | "title") || "newest";
  const urlQuery = searchParams.get("q") || "";

  const [searchInput, setSearchInput] = useState(urlQuery);
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [rejectingJobId, setRejectingJobId] = useState<string | null>(null);
  const [applyingJobId, setApplyingJobId] = useState<string | null>(null);
  const [deleteRejectedOpen, setDeleteRejectedOpen] = useState(false);

  useEffect(() => {
    setSearchInput(urlQuery);
  }, [urlQuery]);

  // Clear selection whenever the list scope changes
  useEffect(() => {
    setSelectedIds([]);
  }, [tab, page, statusParam, workModeParam, rejectedByParam, sortParam, urlQuery]);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      if (searchInput.trim() !== urlQuery) {
        const next = new URLSearchParams(searchParams);
        if (searchInput.trim()) {
          next.set("q", searchInput.trim());
        } else {
          next.delete("q");
        }
        next.set("page", "1");
        setSearchParams(next, { replace: true });
      }
    }, 300);
    return () => window.clearTimeout(timer);
  }, [searchInput, urlQuery, searchParams, setSearchParams]);

  const statsQuery = useJobStatsQuery({ refetchInterval: 30_000 });
  const aiStatusQuery = useAIStatusQuery({ refetchInterval: 30_000 });
  const triggerAI = useTriggerAIEvaluateMutation();
  const startApplication = useStartApplicationFromJobMutation();
  const setOverride = useSetJobOverrideMutation();
  const deleteOverride = useDeleteJobOverrideMutation();
  const bulkSetOverride = useBulkSetJobOverrideMutation();
  const deleteRejected = useDeleteRejectedJobsMutation();

  const jobsQuery = useJobsQuery({
    page,
    size: 20,
    decision: tab === "all" ? undefined : tab,
    status: statusParam,
    work_mode: workModeParam || undefined,
    rejected_by: tab === "rejected" && rejectedByParam ? rejectedByParam : undefined,
    q: urlQuery || undefined,
    sort: sortParam,
  });

  function updateParam(key: string, value: string) {
    const next = new URLSearchParams(searchParams);
    if (!value) {
      next.delete(key);
    } else {
      next.set(key, value);
    }
    if (key === "decision" && value !== "rejected") {
      next.delete("rejected_by");
    }
    next.set("page", "1");
    setSearchParams(next);
  }

  function handleResetFilters() {
    const next = new URLSearchParams();
    if (tab !== "relevant") next.set("decision", tab);
    setSearchInput("");
    setSearchParams(next);
  }

  function handlePageChange(nextPage: number) {
    const next = new URLSearchParams(searchParams);
    next.set("page", String(nextPage));
    setSearchParams(next);
  }

  async function handleStartApply(jobId: string) {
    setApplyingJobId(jobId);
    try {
      const res = await startApplication.mutateAsync(jobId);
      navigate(`/applications/${res.application_id}`);
    } catch (err) {
      toast.error(toUiError(err).message);
    } finally {
      setApplyingJobId(null);
    }
  }

  async function handleQuickReject(job: JobSummary) {
    setRejectingJobId(job.id);
    try {
      await setOverride.mutateAsync({
        jobId: job.id,
        decision: "rejected",
      });
      setSelectedIds((prev) => prev.filter((id) => id !== job.id));
      toast.success(`Rejected "${job.title}"`, {
        action: {
          label: "Undo",
          onClick: () => {
            void deleteOverride
              .mutateAsync(job.id)
              .then(() => toast.info(`Restored "${job.title}"`))
              .catch((err) => toast.error(toUiError(err).message));
          },
        },
      });
    } catch (err) {
      toast.error(toUiError(err).message);
    } finally {
      setRejectingJobId(null);
    }
  }

  async function handleBulkReject() {
    if (selectedIds.length === 0) return;
    try {
      const res = await bulkSetOverride.mutateAsync({
        jobIds: selectedIds,
        decision: "rejected",
      });
      setSelectedIds([]);
      toast.success(`Rejected ${res.updated_count} job${res.updated_count === 1 ? "" : "s"}`);
    } catch (err) {
      toast.error(toUiError(err).message);
    }
  }

  async function handleDeleteAllRejected() {
    try {
      const res = await deleteRejected.mutateAsync(undefined);
      setDeleteRejectedOpen(false);
      if (res.deleted_jobs === 0 && res.deleted_postings === 0) {
        toast.info("No deletable rejected jobs found.");
      } else {
        toast.success(
          `Deleted ${res.deleted_jobs} rejected job${res.deleted_jobs === 1 ? "" : "s"} and ${res.deleted_postings} posting${res.deleted_postings === 1 ? "" : "s"}.`,
        );
      }
    } catch (err) {
      toast.error(toUiError(err).message);
    }
  }

  function handleRowClick(event: MouseEvent<HTMLTableRowElement>, jobId: string) {
    const target = event.target as HTMLElement | null;
    if (target?.closest("a, button, input, select, label")) {
      return;
    }
    navigate(`/jobs/${jobId}`);
  }

  const jobs = useMemo(() => jobsQuery.data?.items ?? [], [jobsQuery.data]);
  const rejectableJobs = useMemo(
    () => jobs.filter((job) => job.filter_decision !== "rejected"),
    [jobs],
  );
  const rejectableIds = useMemo(() => rejectableJobs.map((j) => j.id), [rejectableJobs]);
  const showBulkSelect = tab !== "rejected" && rejectableJobs.length > 0;
  const allRejectableSelected =
    rejectableIds.length > 0 && rejectableIds.every((id) => selectedIds.includes(id));

  function toggleSelectJob(jobId: string) {
    setSelectedIds((prev) =>
      prev.includes(jobId) ? prev.filter((id) => id !== jobId) : [...prev, jobId],
    );
  }

  function toggleSelectAll() {
    if (allRejectableSelected) {
      setSelectedIds([]);
    } else {
      setSelectedIds(rejectableIds);
    }
  }

  const stats = statsQuery.data;
  const aiStatus = aiStatusQuery.data;
  const hasActiveFilters = Boolean(
    urlQuery ||
      workModeParam ||
      statusParam !== "open" ||
      rejectedByParam ||
      sortParam !== "newest",
  );

  async function handleRunFitpathy() {
    try {
      const res = await triggerAI.mutateAsync();
      toast.success(res.message);
    } catch (err) {
      toast.error(toUiError(err).message);
    }
  }

  const tabItems = DECISION_TABS.map((item) => ({
    id: item.id,
    label: item.label,
    count: stats
      ? item.id === "all"
        ? stats.total_open
        : (stats.by_decision[item.id] ?? 0)
      : undefined,
  }));

  return (
    <div className="space-y-5">
      <PageHeader
        title="Discovered Jobs"
        description="Deduplicated canonical job postings filtered against your criteria and verified by Fitpathy AI."
        actions={
          <>
            {aiStatus?.enabled ? (
              <Button
                type="button"
                variant="agent"
                size="sm"
                disabled={triggerAI.isPending || aiStatus.pending_jobs === 0}
                onClick={() => void handleRunFitpathy()}
                title={`Evaluate pending Needs Review & Relevant jobs with ${aiStatus.agent_name} (${aiStatus.batches_used_today}/${aiStatus.daily_batch_limit} batches today)`}
              >
                {triggerAI.isPending ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <FitpathyAvatar size="xs" state={aiStatus.pending_jobs > 0 ? "active" : "idle"} />
                )}
                {triggerAI.isPending
                  ? `Running ${aiStatus.agent_name}…`
                  : aiStatus.pending_jobs > 0
                    ? `Run ${aiStatus.agent_name} (${aiStatus.pending_jobs})`
                    : `${aiStatus.agent_name} up to date`}
              </Button>
            ) : null}
            {tab === "rejected" ? (
              <Button
                type="button"
                variant="outline"
                size="sm"
                disabled={deleteRejected.isPending}
                onClick={() => setDeleteRejectedOpen(true)}
                className="border-status-danger-border/60 text-status-danger hover:border-status-danger-border hover:bg-status-danger-bg/60 hover:text-status-danger"
              >
                <Trash2 className="h-4 w-4" />
                Delete all rejected
              </Button>
            ) : null}
            <Button asChild variant="outline" size="sm">
              <Link to="/filters">
                <SlidersHorizontal className="h-4 w-4" />
                Filter settings
              </Link>
            </Button>
          </>
        }
      />

      {/* Decision Tabs */}
      <SegmentedTabs
        items={tabItems}
        value={tab}
        onChange={(next) => updateParam("decision", next)}
        ariaLabel="Filter jobs by decision"
      />

      {/* Filters toolbar */}
      <div className="flex flex-col gap-2.5 sm:flex-row sm:flex-wrap sm:items-center">
        <div className="relative w-full sm:min-w-[240px] sm:max-w-sm sm:flex-1">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
          <Input
            value={searchInput}
            onChange={(e) => setSearchInput(e.target.value)}
            placeholder="Search job title or company…"
            aria-label="Search jobs"
            className="pl-9 pr-9"
          />
          {searchInput ? (
            <button
              type="button"
              aria-label="Clear search"
              onClick={() => setSearchInput("")}
              className="absolute right-2.5 top-1/2 -translate-y-1/2 rounded-md p-1 text-muted-foreground hover:text-foreground cursor-pointer"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          ) : null}
        </div>

        <div className="grid grid-cols-2 gap-2 sm:flex sm:flex-wrap sm:items-center">
          <Select
            aria-label="Filter by work mode"
            value={workModeParam}
            onChange={(e) => updateParam("work_mode", e.target.value)}
            wrapperClassName="w-full sm:w-auto"
          >
            <option value="">All work modes</option>
            <option value="remote">Remote</option>
            <option value="hybrid">Hybrid</option>
            <option value="onsite">On-site</option>
          </Select>

          <Select
            aria-label="Filter by status"
            value={statusParam}
            onChange={(e) => updateParam("status", e.target.value)}
            wrapperClassName="w-full sm:w-auto"
          >
            <option value="open">Open jobs</option>
            <option value="closed">Closed jobs</option>
          </Select>

          {tab === "rejected" ? (
            <Select
              aria-label="Filter by rejection rule"
              value={rejectedByParam}
              onChange={(e) => updateParam("rejected_by", e.target.value)}
              wrapperClassName="col-span-2 w-full sm:col-span-1 sm:w-auto"
            >
              {REJECTION_RULE_OPTIONS.map((opt) => (
                <option key={opt.value} value={opt.value}>
                  {opt.label}
                </option>
              ))}
            </Select>
          ) : null}

          <Select
            aria-label="Sort jobs"
            value={sortParam}
            onChange={(e) => updateParam("sort", e.target.value)}
            wrapperClassName="col-span-2 w-full sm:col-span-1 sm:w-auto"
          >
            <option value="newest">Newest first</option>
            <option value="match">Highest Fitpathy match</option>
            <option value="company">Company A–Z</option>
            <option value="title">Title A–Z</option>
          </Select>

          {hasActiveFilters ? (
            <Button
              variant="ghost"
              size="sm"
              className="col-span-2 sm:col-span-1"
              onClick={handleResetFilters}
            >
              Reset filters
            </Button>
          ) : null}
        </div>
      </div>

      {/* Bulk Quick-Reject Toolbar */}
      {showBulkSelect && selectedIds.length > 0 ? (
        <div
          role="region"
          aria-label="Bulk job actions"
          className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-status-danger-border/60 bg-status-danger-bg/40 px-3.5 py-2.5 text-sm"
        >
          <span className="font-medium text-foreground">
            {selectedIds.length} job{selectedIds.length === 1 ? "" : "s"} selected
          </span>
          <div className="flex items-center gap-2">
            <Button
              variant="ghost"
              size="sm"
              onClick={() => setSelectedIds([])}
              disabled={bulkSetOverride.isPending}
            >
              Clear
            </Button>
            <Button
              variant="destructive"
              size="sm"
              disabled={bulkSetOverride.isPending}
              onClick={() => void handleBulkReject()}
            >
              <ThumbsDown className="h-3.5 w-3.5" />
              {bulkSetOverride.isPending
                ? "Rejecting…"
                : `Reject selected (${selectedIds.length})`}
            </Button>
          </div>
        </div>
      ) : null}

      {/* Results container */}
      {jobsQuery.isError ? (
        <ErrorState
          title="Could not load discovered jobs"
          description="There was a problem retrieving job listings."
          onRetry={() => void jobsQuery.refetch()}
        />
      ) : (
        <Card className="overflow-hidden">
          {jobsQuery.isLoading ? (
            <div className="space-y-3 p-4 sm:p-5">
              <Skeleton className="h-16 w-full" />
              <Skeleton className="h-16 w-full" />
              <Skeleton className="h-16 w-full" />
            </div>
          ) : jobs.length === 0 ? (
            <div className="p-4 sm:p-6">
              <EmptyState
                icon={<Briefcase className="h-5 w-5" />}
                title="No jobs match this view"
                description={
                  tab === "relevant"
                    ? "No un-applied relevant open jobs yet. Trigger a scan on your job sources, check Application Tracker for applied roles, or tune your filter settings."
                    : "Try adjusting your search or filter criteria."
                }
                action={
                  <>
                    <Button asChild size="sm" variant="outline">
                      <Link to="/sources">Go to Job Sources</Link>
                    </Button>
                    <Button asChild size="sm">
                      <Link to="/filters">Edit Filter Settings</Link>
                    </Button>
                  </>
                }
              />
            </div>
          ) : isCompact ? (
            /* Mobile & Tablet Card Feed (< 1024px) — Zero horizontal overflow */
            <>
              {showBulkSelect ? (
                <div className="flex items-center justify-between border-b border-border/80 bg-surface-subtle/40 px-4 py-2.5 text-xs">
                  <label className="inline-flex cursor-pointer items-center gap-2 font-medium text-muted-foreground">
                    <input
                      type="checkbox"
                      checked={allRejectableSelected}
                      onChange={toggleSelectAll}
                      aria-label="Select all rejectable jobs on this page"
                      className="h-4 w-4 rounded border-border accent-primary cursor-pointer"
                    />
                    Select all on page
                  </label>
                  <span className="font-mono tabular-nums text-muted-foreground">
                    {rejectableJobs.length} shown
                  </span>
                </div>
              ) : null}
              <div className="divide-y divide-border/80">
                {jobs.map((job) => {
                  const signalHint = getSignalHint(job);
                  const canReject = job.filter_decision !== "rejected";
                  const isSelected = selectedIds.includes(job.id);
                  const isRejecting = rejectingJobId === job.id;
                  const isApplying = applyingJobId === job.id;
                  return (
                    <article key={job.id} className="space-y-3 p-4">
                      <div className="flex items-start gap-3">
                        {showBulkSelect && canReject ? (
                          <input
                            type="checkbox"
                            checked={isSelected}
                            onChange={() => toggleSelectJob(job.id)}
                            aria-label={`Select ${job.title}`}
                            className="mt-1 h-4 w-4 shrink-0 rounded border-border accent-primary cursor-pointer"
                          />
                        ) : null}
                        <CompanyLogo
                          name={job.company_name ?? "Company"}
                          logoUrl={job.company_logo_url}
                          size="md"
                        />
                        <div className="min-w-0 flex-1 space-y-1">
                          <Link
                            to={`/jobs/${job.id}`}
                            className="block font-display text-sm font-bold leading-snug text-foreground hover:text-primary hover:underline break-words"
                          >
                            {job.title}
                          </Link>
                          <p className="text-xs text-muted-foreground">
                            <span className="font-medium text-foreground/85">
                              {job.company_name ?? "Unknown company"}
                            </span>
                            {job.seniority ? ` · ${job.seniority.replace("_", " ")}` : ""}
                          </p>
                        </div>
                      </div>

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
                        {job.work_mode ? (
                          <Badge variant="outline" className="capitalize">
                            {job.work_mode}
                          </Badge>
                        ) : null}
                        {job.posting_count > 1 ? (
                          <Badge variant="secondary" className="gap-1">
                            <Layers className="h-3 w-3" />
                            {job.posting_count} sources
                          </Badge>
                        ) : null}
                        {job.is_repost ? <Badge variant="muted">Repost</Badge> : null}
                      </div>

                      <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-muted-foreground">
                        <span className="inline-flex min-w-0 items-center gap-1">
                          <MapPin className="h-3.5 w-3.5 shrink-0" />
                          <span className="truncate">{formatLocationSummary(job)}</span>
                        </span>
                        <span
                          className="shrink-0 tabular-nums"
                          title={formatAbsoluteTime(job.first_seen_at)}
                        >
                          {formatRelativeTime(job.first_seen_at)}
                        </span>
                      </div>

                      {signalHint ? (
                        <p className="rounded-lg border border-border/60 bg-surface-subtle/60 px-2.5 py-2 text-xs leading-relaxed text-muted-foreground break-words">
                          {signalHint}
                        </p>
                      ) : null}

                      <div className="flex flex-wrap items-center gap-2 pt-1">
                        {job.application_id && job.application_status ? (
                          <Button asChild variant="secondary" size="sm" className="flex-1">
                            <Link to={`/applications/${job.application_id}`}>
                              <ApplicationStatusBadge status={job.application_status} />
                            </Link>
                          </Button>
                        ) : (
                          <Button
                            variant="default"
                            size="sm"
                            className="flex-1"
                            disabled={isApplying}
                            onClick={() => void handleStartApply(job.id)}
                          >
                            {isApplying ? (
                              <Loader2 className="h-3.5 w-3.5 animate-spin" />
                            ) : (
                              <Send className="h-3.5 w-3.5" />
                            )}
                            {isApplying ? "Opening…" : "Apply"}
                          </Button>
                        )}
                        {canReject ? (
                          <Button
                            variant="outline"
                            size="sm"
                            aria-label={`Reject ${job.title}`}
                            disabled={isRejecting || bulkSetOverride.isPending}
                            onClick={() => void handleQuickReject(job)}
                            className="border-status-danger-border/60 text-status-danger hover:border-status-danger-border hover:bg-status-danger-bg/60 hover:text-status-danger"
                          >
                            {isRejecting ? (
                              <Loader2 className="h-3.5 w-3.5 animate-spin" />
                            ) : (
                              <ThumbsDown className="h-3.5 w-3.5" />
                            )}
                            Reject
                          </Button>
                        ) : null}
                        <Button asChild variant="outline" size="sm">
                          <Link to={`/jobs/${job.id}`} aria-label={`View ${job.title}`}>
                            View
                            <ArrowUpRight className="h-3.5 w-3.5" />
                          </Link>
                        </Button>
                      </div>
                    </article>
                  );
                })}
              </div>

              <PaginationBar
                page={jobsQuery.data?.page ?? 1}
                pages={jobsQuery.data?.pages ?? 1}
                total={jobsQuery.data?.total ?? 0}
                onPageChange={handlePageChange}
              />
            </>
          ) : (
            /* Desktop Fixed-Layout Table (>= 1024px) — Actions ALWAYS visible without horizontal scroll */
            <>
              <Table className="table-fixed">
                <TableHeader>
                  <TableRow>
                    {showBulkSelect ? (
                      <TableHead className="w-10 pr-0">
                        <input
                          type="checkbox"
                          checked={allRejectableSelected}
                          onChange={toggleSelectAll}
                          aria-label="Select all rejectable jobs on this page"
                          className="h-4 w-4 rounded border-border accent-primary cursor-pointer"
                        />
                      </TableHead>
                    ) : null}
                    <TableHead className="w-[38%]">Role &amp; Company</TableHead>
                    <TableHead className="w-[19%]">Location &amp; Mode</TableHead>
                    <TableHead className="w-[17%]">Decision</TableHead>
                    <TableHead className="hidden xl:table-cell w-[104px]">Discovered</TableHead>
                    <TableHead className="w-[216px] xl:w-[236px] text-right">Actions</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {jobs.map((job) => {
                    const signalHint = getSignalHint(job);
                    const canReject = job.filter_decision !== "rejected";
                    const isSelected = selectedIds.includes(job.id);
                    const isRejecting = rejectingJobId === job.id;
                    const isApplying = applyingJobId === job.id;
                    const locSummary = formatLocationSummary(job);
                    return (
                      <TableRow
                        key={job.id}
                        className="cursor-pointer"
                        onClick={(event) => handleRowClick(event, job.id)}
                      >
                        {showBulkSelect ? (
                          <TableCell className="w-10 pr-0">
                            {canReject ? (
                              <input
                                type="checkbox"
                                checked={isSelected}
                                onChange={() => toggleSelectJob(job.id)}
                                aria-label={`Select ${job.title}`}
                                className="h-4 w-4 rounded border-border accent-primary cursor-pointer"
                              />
                            ) : null}
                          </TableCell>
                        ) : null}
                        <TableCell className="min-w-0">
                          <div className="flex min-w-0 items-center gap-3">
                            <CompanyLogo
                              name={job.company_name ?? "Company"}
                              logoUrl={job.company_logo_url}
                              size="md"
                            />
                            <div className="min-w-0 flex-1">
                              <div className="flex flex-wrap items-center gap-1.5">
                                <Link
                                  to={`/jobs/${job.id}`}
                                  title={job.title}
                                  className="line-clamp-2 font-semibold leading-snug text-foreground underline-offset-4 hover:text-primary hover:underline break-words"
                                >
                                  {job.title}
                                </Link>
                                {job.posting_count > 1 ? (
                                  <Badge variant="secondary" className="gap-1 text-[10px]">
                                    <Layers className="h-3 w-3" />
                                    {job.posting_count} sources
                                  </Badge>
                                ) : null}
                                {job.is_repost ? (
                                  <Badge variant="muted" className="text-[10px]">
                                    Repost
                                  </Badge>
                                ) : null}
                              </div>
                              <p className="mt-0.5 truncate text-xs text-muted-foreground">
                                {job.company_name ?? "Unknown company"}
                                {job.seniority ? ` · ${job.seniority.replace("_", " ")}` : ""}
                                <span
                                  className="xl:hidden tabular-nums"
                                  title={formatAbsoluteTime(job.first_seen_at)}
                                >
                                  {" "}
                                  · {formatRelativeTime(job.first_seen_at)}
                                </span>
                              </p>
                            </div>
                          </div>
                        </TableCell>
                        <TableCell className="min-w-0">
                          <div className="space-y-1">
                            <p className="truncate text-sm" title={locSummary}>
                              {locSummary}
                            </p>
                            {job.work_mode ? (
                              <Badge variant="outline" className="text-[10px] capitalize">
                                {job.work_mode}
                              </Badge>
                            ) : null}
                          </div>
                        </TableCell>
                        <TableCell className="min-w-0">
                          <div className="space-y-1">
                            <div className="flex flex-wrap items-center gap-1">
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
                            {signalHint ? (
                              <p
                                className="truncate text-xs text-muted-foreground"
                                title={signalHint}
                              >
                                {signalHint}
                              </p>
                            ) : null}
                          </div>
                        </TableCell>
                        <TableCell
                          className="hidden xl:table-cell text-xs tabular-nums text-muted-foreground whitespace-nowrap"
                          title={formatAbsoluteTime(job.first_seen_at)}
                        >
                          {formatRelativeTime(job.first_seen_at)}
                        </TableCell>
                        <TableCell className="text-right">
                          <div className="inline-flex items-center justify-end gap-1.5">
                            {job.application_id && job.application_status ? (
                              <Link
                                to={`/applications/${job.application_id}`}
                                title="Open tracked application"
                              >
                                <ApplicationStatusBadge status={job.application_status} />
                              </Link>
                            ) : (
                              <Button
                                variant="default"
                                size="sm"
                                className="px-2.5"
                                disabled={isApplying}
                                onClick={() => void handleStartApply(job.id)}
                              >
                                {isApplying ? (
                                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                                ) : (
                                  <Send className="h-3.5 w-3.5" />
                                )}
                                Apply
                              </Button>
                            )}
                            {canReject ? (
                              <Button
                                variant="outline"
                                size="sm"
                                title="Mark as rejected"
                                aria-label={`Reject ${job.title}`}
                                disabled={isRejecting || bulkSetOverride.isPending}
                                onClick={() => void handleQuickReject(job)}
                                className="px-2 xl:px-2.5 border-status-danger-border/60 text-status-danger hover:border-status-danger-border hover:bg-status-danger-bg/60 hover:text-status-danger"
                              >
                                {isRejecting ? (
                                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                                ) : (
                                  <ThumbsDown className="h-3.5 w-3.5" />
                                )}
                                <span className="hidden xl:inline">Reject</span>
                              </Button>
                            ) : null}
                            <Button asChild variant="outline" size="sm" className="px-2.5">
                              <Link to={`/jobs/${job.id}`} aria-label={`View ${job.title}`}>
                                View
                                <ArrowUpRight className="h-3.5 w-3.5" />
                              </Link>
                            </Button>
                          </div>
                        </TableCell>
                      </TableRow>
                    );
                  })}
                </TableBody>
              </Table>

              <PaginationBar
                page={jobsQuery.data?.page ?? 1}
                pages={jobsQuery.data?.pages ?? 1}
                total={jobsQuery.data?.total ?? 0}
                onPageChange={handlePageChange}
              />
            </>
          )}
        </Card>
      )}

      <ConfirmDialog
        open={deleteRejectedOpen}
        onOpenChange={setDeleteRejectedOpen}
        title="Delete all rejected jobs?"
        description="This permanently removes all open and closed rejected jobs along with their raw postings and filter history to reclaim database storage. Jobs linked to tracked applications are preserved. Deleted open postings are remembered with lightweight tombstones so future scans will not re-import them."
        confirmLabel="Delete all rejected"
        destructive
        isPending={deleteRejected.isPending}
        onConfirm={() => void handleDeleteAllRejected()}
      />
    </div>
  );
}
