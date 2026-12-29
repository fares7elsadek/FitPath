import {
  ArrowUpRight,
  Briefcase,
  Layers,
  LayoutGrid,
  Loader2,
  MapPin,
  Search,
  Send,
  SlidersHorizontal,
  Table as TableIcon,
  ThumbsDown,
  Trash2,
  X,
} from "lucide-react";
import { useEffect, useMemo, useState, type MouseEvent } from "react";
import { Link, useNavigate, useSearchParams } from "react-router-dom";
import { toast } from "sonner";

import { useStartApplicationFromJobMutation } from "@/api/queries/applications";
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
import {
  FitpathyLiveBanner,
  FitpathyRunButton,
} from "@/components/brand/FitpathyRunPanel";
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
import { useFitpathyRunner } from "@/features/filters/useFitpathyRunner";
import { toUiError } from "@/lib/errors";
import {
  formatAbsoluteTime,
  formatCompactRelativeTime,
  formatSalaryRange,
  isNewWithinHours,
} from "@/lib/format";
import { useIsCompactViewport } from "@/lib/use-media-query";
import { cn } from "@/lib/utils";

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

export function getMatchTier(percentage: number): {
  label: string;
  toneClass: string;
  barClass: string;
  badgeVariant: "fitpathy" | "info" | "warning" | "danger";
} {
  if (percentage >= 80) {
    return {
      label: "Excellent",
      toneClass: "text-agent",
      barClass: "bg-agent",
      badgeVariant: "fitpathy",
    };
  }
  if (percentage >= 65) {
    return {
      label: "Good",
      toneClass: "text-status-info",
      barClass: "bg-status-info",
      badgeVariant: "info",
    };
  }
  return {
    label: "Low",
    toneClass: "text-status-warning",
    barClass: "bg-status-warning",
    badgeVariant: "warning",
  };
}

export function MatchScorePill({
  percentage,
  agentName = "Fitpathy",
  showTier = false,
}: {
  percentage: number;
  agentName?: string;
  showTier?: boolean;
}) {
  const tier = getMatchTier(percentage);

  return (
    <span
      className="inline-flex items-center gap-1.5 rounded-[6px] border border-border bg-surface-subtle px-2 py-0.5 font-mono text-xs tabular-nums"
      aria-label={`${agentName} match score ${percentage}% (${tier.label} match)`}
    >
      <span className="h-1.5 w-6 overflow-hidden rounded-full bg-background" aria-hidden="true">
        <span
          className={cn("block h-full rounded-full", tier.barClass)}
          style={{ width: `${Math.min(100, Math.max(8, percentage))}%` }}
        />
      </span>
      {showTier ? (
        <span className={cn("font-sans text-[11px] font-medium", tier.toneClass)}>
          {tier.label} ·
        </span>
      ) : null}
      <span className={cn("font-medium", tier.toneClass)}>{percentage}% match</span>
    </span>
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
  return "Location unspecified";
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

function extractCardSkills(job: JobSummary): { skills: string[]; minYears: number | null } {
  const facts = (job.extracted_facts ?? {}) as Record<string, unknown>;
  const langs = Array.isArray(facts.skills_required_languages)
    ? (facts.skills_required_languages as string[])
    : [];
  const frameworks = Array.isArray(facts.skills_required_frameworks)
    ? (facts.skills_required_frameworks as string[])
    : [];
  const other = Array.isArray(facts.skills_required_other)
    ? (facts.skills_required_other as string[])
    : [];
  const merged = Array.from(new Set([...langs, ...frameworks, ...other])).slice(0, 4);
  const minYears = typeof facts.min_years === "number" ? facts.min_years : null;
  return { skills: merged, minYears };
}

function formatSentenceWord(raw: string): string {
  const clean = raw.replace(/_/g, " ");
  return clean.charAt(0).toUpperCase() + clean.slice(1);
}

export function JobsPage() {
  const navigate = useNavigate();
  const isCompact = useIsCompactViewport();
  const [searchParams, setSearchParams] = useSearchParams();

  const tab = (searchParams.get("decision") as DecisionTab) || "relevant";
  const page = Math.max(1, Number(searchParams.get("page") || "1") || 1);
  const statusParam = (searchParams.get("status") as JobStatus) || "open";
  const workModeParam = searchParams.get("work_mode") || "";
  const rejectedByParam = searchParams.get("rejected_by") || "";
  const sortParam =
    (searchParams.get("sort") as "newest" | "match" | "company" | "title") || "newest";
  const viewMode = searchParams.get("view") === "table" ? "table" : "grid";
  const urlQuery = searchParams.get("q") || "";

  const [searchInput, setSearchInput] = useState(urlQuery);
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [rejectingJobIds, setRejectingJobIds] = useState<Set<string>>(() => new Set());
  const [applyingJobIds, setApplyingJobIds] = useState<Set<string>>(() => new Set());
  const [deleteRejectedOpen, setDeleteRejectedOpen] = useState(false);

  useEffect(() => {
    setSearchInput(urlQuery);
  }, [urlQuery]);

  useEffect(() => {
    setSelectedIds([]);
  }, [tab, page, statusParam, workModeParam, rejectedByParam, sortParam, urlQuery]);

  useEffect(() => {
    const trimmed = searchInput.trim();
    if (trimmed === urlQuery) return;
    const timer = window.setTimeout(() => {
      setSearchParams(
        (prev) => {
          const next = new URLSearchParams(prev);
          if (trimmed) {
            next.set("q", trimmed);
          } else {
            next.delete("q");
          }
          next.set("page", "1");
          return next;
        },
        { replace: true },
      );
    }, 300);
    return () => window.clearTimeout(timer);
  }, [searchInput, urlQuery, setSearchParams]);

  const statsQuery = useJobStatsQuery({ refetchInterval: 30_000 });
  const fitpathy = useFitpathyRunner();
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

  useEffect(() => {
    if (
      jobsQuery.data &&
      !jobsQuery.isPlaceholderData &&
      jobsQuery.data.pages > 0 &&
      page > jobsQuery.data.pages
    ) {
      setSearchParams(
        (prev) => {
          const next = new URLSearchParams(prev);
          next.set("page", String(jobsQuery.data.pages));
          return next;
        },
        { replace: true },
      );
    }
  }, [jobsQuery.data, jobsQuery.isPlaceholderData, page, setSearchParams]);

  function updateParam(key: string, value: string) {
    setSearchParams((prev) => {
      const next = new URLSearchParams(prev);
      if (!value) {
        next.delete(key);
      } else {
        next.set(key, value);
      }
      if (key === "decision" && value !== "rejected") {
        next.delete("rejected_by");
      }
      if (key !== "view") {
        next.set("page", "1");
      }
      return next;
    });
  }

  function handleResetFilters() {
    const next = new URLSearchParams();
    if (tab !== "relevant") next.set("decision", tab);
    if (viewMode === "table") next.set("view", "table");
    setSearchInput("");
    setSearchParams(next);
  }

  function handlePageChange(nextPage: number) {
    setSearchParams((prev) => {
      const next = new URLSearchParams(prev);
      next.set("page", String(nextPage));
      return next;
    });
  }

  async function handleStartApply(jobId: string) {
    if (applyingJobIds.has(jobId)) return;
    setApplyingJobIds((prev) => new Set(prev).add(jobId));
    try {
      const res = await startApplication.mutateAsync(jobId);
      navigate(`/applications/${res.application_id}`);
    } catch (err) {
      toast.error(toUiError(err).message);
    } finally {
      setApplyingJobIds((prev) => {
        const next = new Set(prev);
        next.delete(jobId);
        return next;
      });
    }
  }

  async function handleQuickReject(job: JobSummary) {
    if (rejectingJobIds.has(job.id)) return;
    setRejectingJobIds((prev) => new Set(prev).add(job.id));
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
      setRejectingJobIds((prev) => {
        const next = new Set(prev);
        next.delete(job.id);
        return next;
      });
    }
  }

  async function handleBulkReject() {
    if (selectedIds.length === 0 || bulkSetOverride.isPending) return;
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
    if (deleteRejected.isPending) return;
    try {
      const res = await deleteRejected.mutateAsync(undefined);
      setDeleteRejectedOpen(false);
      if (res.deleted_jobs === 0 && res.deleted_postings === 0) {
        toast.info("No deletable rejected jobs found");
      } else {
        toast.success(
          `Deleted ${res.deleted_jobs} rejected job${res.deleted_jobs === 1 ? "" : "s"} and ${res.deleted_postings} posting${res.deleted_postings === 1 ? "" : "s"}`,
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
  const hasActiveFilters = Boolean(
    urlQuery ||
      workModeParam ||
      statusParam !== "open" ||
      rejectedByParam ||
      sortParam !== "newest",
  );

  const tabItems = DECISION_TABS.map((item) => ({
    id: item.id,
    label: item.label,
    count: stats
      ? item.id === "all"
        ? stats.total_open
        : (stats.by_decision[item.id] ?? 0)
      : undefined,
  }));

  const effectiveView = isCompact ? "grid" : viewMode;

  return (
    <div className="space-y-5">
      <PageHeader
        title="Discovered Jobs"
        description="Developer job feed deduplicated across ATS boards and ranked by Fitpathy"
        actions={
          <>
            <FitpathyRunButton runner={fitpathy} />
            {tab === "rejected" ? (
              <Button
                type="button"
                variant="outline"
                size="sm"
                disabled={deleteRejected.isPending}
                onClick={() => setDeleteRejectedOpen(true)}
                className="border-status-danger-border text-status-danger hover:bg-status-danger-bg hover:text-status-danger"
              >
                <Trash2 className="h-4 w-4" strokeWidth={1.5} />
                Delete all rejected
              </Button>
            ) : null}
            <Button asChild variant="outline" size="sm">
              <Link to="/filters">
                <SlidersHorizontal className="h-4 w-4" strokeWidth={1.5} />
                Filter settings
              </Link>
            </Button>
          </>
        }
      />

      <FitpathyLiveBanner runner={fitpathy} />

      {/* Feed Tabs + Search & Filter Toolbar */}
      <div className="space-y-3">
        <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
          <SegmentedTabs
            variant="pill"
            items={tabItems}
            value={tab}
            onChange={(next) => updateParam("decision", next)}
            ariaLabel="Filter jobs by decision"
          />

          {/* Desktop Feed / Table Switcher */}
          {!isCompact ? (
            <div
              role="group"
              aria-label="Job list layout"
              className="inline-flex shrink-0 self-start rounded-[10px] border border-border bg-surface-subtle p-1 lg:self-auto"
            >
              <button
                type="button"
                onClick={() => updateParam("view", "")}
                className={cn(
                  "inline-flex h-7 items-center gap-1.5 rounded-[7px] px-2.5 text-xs transition-colors duration-150 cursor-pointer",
                  effectiveView === "grid"
                    ? "fp-nav-active font-medium text-foreground"
                    : "text-muted-foreground hover:text-foreground",
                )}
              >
                <LayoutGrid className="h-3.5 w-3.5" strokeWidth={1.5} />
                Feed
              </button>
              <button
                type="button"
                onClick={() => updateParam("view", "table")}
                className={cn(
                  "inline-flex h-7 items-center gap-1.5 rounded-[7px] px-2.5 text-xs transition-colors duration-150 cursor-pointer",
                  effectiveView === "table"
                    ? "fp-nav-active font-medium text-foreground"
                    : "text-muted-foreground hover:text-foreground",
                )}
              >
                <TableIcon className="h-3.5 w-3.5" strokeWidth={1.5} />
                Table
              </button>
            </div>
          ) : null}
        </div>

        {/* Search & Filters Row */}
        <div className="flex flex-col gap-2 sm:flex-row sm:flex-wrap sm:items-center">
          <div className="relative w-full sm:min-w-[240px] sm:max-w-sm sm:flex-1">
            <Search
              strokeWidth={1.5}
              className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground"
            />
            <Input
              value={searchInput}
              onChange={(e) => setSearchInput(e.target.value)}
              placeholder="Search jobs"
              aria-label="Search jobs"
              className="pl-9 pr-9"
            />
            {searchInput ? (
              <button
                type="button"
                aria-label="Clear search"
                onClick={() => setSearchInput("")}
                className="absolute right-2.5 top-1/2 -translate-y-1/2 rounded-[6px] p-1 text-muted-foreground hover:text-foreground cursor-pointer"
              >
                <X className="h-3.5 w-3.5" strokeWidth={1.5} />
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
      </div>

      {/* Bulk Quick-Reject Toolbar */}
      {showBulkSelect && selectedIds.length > 0 ? (
        <div
          role="region"
          aria-label="Bulk job actions"
          className="flex flex-wrap items-center justify-between gap-2 rounded-[12px] border border-brand-border bg-brand-subtle px-4 py-2.5 text-sm"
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
              <ThumbsDown className="h-3.5 w-3.5" strokeWidth={1.5} />
              {bulkSetOverride.isPending
                ? "Rejecting…"
                : `Reject selected (${selectedIds.length})`}
            </Button>
          </div>
        </div>
      ) : null}

      {/* Main Content */}
      {jobsQuery.isError ? (
        <ErrorState
          title="Could not load discovered jobs"
          description="There was a problem retrieving job listings."
          onRetry={() => void jobsQuery.refetch()}
        />
      ) : jobsQuery.isLoading ? (
        <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
          <Skeleton className="h-56 w-full rounded-[14px]" />
          <Skeleton className="h-56 w-full rounded-[14px]" />
          <Skeleton className="h-56 w-full rounded-[14px]" />
          <Skeleton className="h-56 w-full rounded-[14px]" />
          <Skeleton className="h-56 w-full rounded-[14px]" />
          <Skeleton className="h-56 w-full rounded-[14px]" />
        </div>
      ) : jobs.length === 0 ? (
        <EmptyState
          icon={<Briefcase className="h-4 w-4" strokeWidth={1.5} />}
          title="No jobs match this view"
          description={
            tab === "relevant"
              ? "No un-applied relevant open jobs yet. Run a scan on your job sources, check Applications for tracked roles, or adjust your filter settings."
              : "Try adjusting your search or filter criteria."
          }
          action={
            <>
              <Button asChild size="sm" variant="outline">
                <Link to="/sources">Go to Job Sources</Link>
              </Button>
              <Button asChild variant="brand" size="sm">
                <Link to="/filters">Edit Filter Settings</Link>
              </Button>
            </>
          }
        />
      ) : effectiveView === "grid" ? (
        /* daily.dev-Inspired Discovery Card Feed */
        <div className="space-y-4">
          {showBulkSelect ? (
            <div className="flex items-center justify-between rounded-[10px] border border-border bg-surface-subtle px-3.5 py-2 text-xs">
              <label className="inline-flex cursor-pointer items-center gap-2 font-medium text-foreground-secondary hover:text-foreground">
                <input
                  type="checkbox"
                  checked={allRejectableSelected}
                  onChange={toggleSelectAll}
                  aria-label="Select all rejectable jobs on this page"
                  className="h-4 w-4 rounded border-input accent-brand cursor-pointer"
                />
                Select all on page
              </label>
              <span className="font-mono tabular-nums text-muted-foreground">
                {jobs.length} of {jobsQuery.data?.total ?? jobs.length} shown
              </span>
            </div>
          ) : null}

          <div
            className={cn(
              "relative grid gap-4 md:grid-cols-2 xl:grid-cols-3 transition-opacity duration-150",
              jobsQuery.isPlaceholderData && jobsQuery.isFetching && "opacity-60",
            )}
          >
            {jobs.map((job) => {
              const signalHint = getSignalHint(job);
              const canReject = job.filter_decision !== "rejected";
              const isSelected = selectedIds.includes(job.id);
              const isRejecting = rejectingJobIds.has(job.id);
              const isApplying = applyingJobIds.has(job.id);
              const locSummary = formatLocationSummary(job);
              const salary = formatSalaryRange(
                job.salary_min,
                job.salary_max,
                job.salary_currency,
                job.salary_interval,
              );
              const isNew = isNewWithinHours(job.first_seen_at, 24);
              const { skills, minYears } = extractCardSkills(job);

              return (
                <article
                  key={job.id}
                  data-selected={isSelected ? "true" : undefined}
                  className={cn(
                    "fp-surface-interactive group flex flex-col justify-between rounded-[14px] border bg-card p-4",
                    isSelected ? "border-brand bg-brand-subtle/30" : "border-border",
                  )}
                >
                  <div className="space-y-3">
                    {/* Card Header: Checkbox + Company Logo + Name + Discovery Date + New */}
                    <div className="flex items-start justify-between gap-2.5">
                      <div className="flex min-w-0 items-center gap-2.5">
                        {showBulkSelect && canReject ? (
                          <input
                            type="checkbox"
                            checked={isSelected}
                            onChange={() => toggleSelectJob(job.id)}
                            aria-label={`Select ${job.title}`}
                            className="h-4 w-4 shrink-0 rounded border-input accent-brand cursor-pointer"
                          />
                        ) : null}
                        <CompanyLogo
                          name={job.company_name ?? "Company"}
                          logoUrl={job.company_logo_url}
                          size="md"
                        />
                        <div className="min-w-0">
                          <p className="truncate text-xs font-medium text-foreground-secondary">
                            {job.company_name ?? "Unknown company"}
                          </p>
                          <div className="flex items-center gap-1.5 font-mono text-[11px] tabular-nums text-muted-foreground">
                            <span title={formatAbsoluteTime(job.first_seen_at)}>
                              {formatCompactRelativeTime(job.first_seen_at)}
                            </span>
                            {job.seniority ? (
                              <>
                                <span>·</span>
                                <span className="font-sans">
                                  {formatSentenceWord(job.seniority)}
                                </span>
                              </>
                            ) : null}
                          </div>
                        </div>
                      </div>

                      <div className="flex shrink-0 flex-wrap items-center justify-end gap-1">
                        {isNew ? <Badge variant="default">New</Badge> : null}
                        {job.posting_count > 1 ? (
                          <Badge variant="secondary" className="gap-1">
                            <Layers className="h-3 w-3" strokeWidth={1.5} />
                            {job.posting_count} sources
                          </Badge>
                        ) : null}
                        {job.is_repost ? <Badge variant="muted">Repost</Badge> : null}
                      </div>
                    </div>

                    {/* Title */}
                    <Link
                      to={`/jobs/${job.id}`}
                      className="block line-clamp-2 text-[15px] font-semibold leading-snug tracking-[-0.01em] text-foreground transition-colors duration-150 group-hover:text-brand break-words"
                    >
                      {job.title}
                    </Link>

                    {/* Match Score & Verification Badges */}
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
                          showTier
                        />
                      ) : null}
                    </div>

                    {/* Location, Work Mode, Employment Type, Salary */}
                    <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-foreground-secondary">
                      <span className="inline-flex min-w-0 max-w-full items-center gap-1">
                        <MapPin className="h-3.5 w-3.5 shrink-0 text-muted-foreground" strokeWidth={1.5} />
                        <span className="truncate">{locSummary}</span>
                      </span>
                      {job.work_mode &&
                      !locSummary.toLowerCase().includes(job.work_mode.toLowerCase()) ? (
                        <>
                          <span className="text-muted-foreground/50">·</span>
                          <span className="capitalize text-muted-foreground">{job.work_mode}</span>
                        </>
                      ) : null}
                      {job.employment_type ? (
                        <>
                          <span className="text-muted-foreground/50">·</span>
                          <span className="text-muted-foreground">
                            {formatSentenceWord(job.employment_type)}
                          </span>
                        </>
                      ) : null}
                      {salary ? (
                        <>
                          <span className="text-muted-foreground/50">·</span>
                          <span className="font-mono text-[11.5px] font-medium tabular-nums text-status-success">
                            {salary}
                          </span>
                        </>
                      ) : null}
                    </div>

                    {/* Extracted Skills & Experience Chips (daily.dev tag pills) */}
                    {skills.length > 0 || minYears !== null ? (
                      <div className="flex flex-wrap items-center gap-1">
                        {minYears !== null ? (
                          <span className="rounded-[5px] border border-border bg-background/70 px-1.5 py-0.5 font-mono text-[11px] tabular-nums text-foreground-secondary">
                            {minYears}+ yrs
                          </span>
                        ) : null}
                        {skills.map((skill) => (
                          <span
                            key={skill}
                            className="rounded-[5px] border border-border bg-background/70 px-1.5 py-0.5 font-mono text-[11px] text-foreground-secondary"
                          >
                            #{skill.toLowerCase()}
                          </span>
                        ))}
                      </div>
                    ) : null}

                    {/* AI Rationale / Rule Signal */}
                    {signalHint ? (
                      <p className="line-clamp-2 text-xs leading-5 text-muted-foreground break-words">
                        {signalHint}
                      </p>
                    ) : null}
                  </div>

                  {/* Card Footer Action Bar */}
                  <div className="mt-4 flex items-center justify-between gap-2 border-t border-border pt-3">
                    <div className="flex items-center gap-1.5">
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
                          disabled={isApplying}
                          onClick={() => void handleStartApply(job.id)}
                        >
                          {isApplying ? (
                            <Loader2 className="h-3.5 w-3.5 animate-spin" />
                          ) : (
                            <Send className="h-3.5 w-3.5" strokeWidth={1.5} />
                          )}
                          {isApplying ? "Opening…" : "Apply"}
                        </Button>
                      )}

                      {canReject ? (
                        <Button
                          variant="ghost"
                          size="sm"
                          aria-label={`Reject ${job.title}`}
                          disabled={isRejecting || bulkSetOverride.isPending}
                          onClick={() => void handleQuickReject(job)}
                          className="text-muted-foreground hover:bg-status-danger-bg hover:text-status-danger"
                        >
                          {isRejecting ? (
                            <Loader2 className="h-3.5 w-3.5 animate-spin" />
                          ) : (
                            <ThumbsDown className="h-3.5 w-3.5" strokeWidth={1.5} />
                          )}
                          Reject
                        </Button>
                      ) : null}
                    </div>

                    <Button asChild variant="outline" size="sm">
                      <Link to={`/jobs/${job.id}`} aria-label={`View ${job.title}`}>
                        View
                        <ArrowUpRight className="h-3.5 w-3.5" strokeWidth={1.5} />
                      </Link>
                    </Button>
                  </div>
                </article>
              );
            })}
          </div>

          <Card className="overflow-hidden">
            <PaginationBar
              page={jobsQuery.data?.page ?? 1}
              pages={jobsQuery.data?.pages ?? 1}
              total={jobsQuery.data?.total ?? 0}
              onPageChange={handlePageChange}
            />
          </Card>
        </div>
      ) : (
        /* Optional Dense Desktop Table View */
        <Card className="relative overflow-hidden">
          {jobsQuery.isPlaceholderData && jobsQuery.isFetching ? (
            <div
              aria-hidden="true"
              className="fp-loading-bar absolute inset-x-0 top-0 z-10 h-0.5 overflow-hidden bg-surface-subtle"
            />
          ) : null}
          <Table
            className={cn(
              "table-fixed transition-opacity duration-150",
              jobsQuery.isPlaceholderData && jobsQuery.isFetching && "opacity-60",
            )}
          >
            <TableHeader>
              <TableRow>
                {showBulkSelect ? (
                  <TableHead className="w-10 pr-0">
                    <input
                      type="checkbox"
                      checked={allRejectableSelected}
                      onChange={toggleSelectAll}
                      aria-label="Select all rejectable jobs on this page"
                      className="h-4 w-4 rounded border-input accent-brand cursor-pointer"
                    />
                  </TableHead>
                ) : null}
                <TableHead>Role &amp; company</TableHead>
                <TableHead className="w-[172px]">Location &amp; mode</TableHead>
                <TableHead className="w-[228px]">Verification</TableHead>
                <TableHead className="hidden xl:table-cell w-[124px]">Discovered</TableHead>
                <TableHead className="w-[252px] text-right">Actions</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {jobs.map((job) => {
                const signalHint = getSignalHint(job);
                const canReject = job.filter_decision !== "rejected";
                const isSelected = selectedIds.includes(job.id);
                const isRejecting = rejectingJobIds.has(job.id);
                const isApplying = applyingJobIds.has(job.id);
                const locSummary = formatLocationSummary(job);

                return (
                  <TableRow
                    key={job.id}
                    data-selected={isSelected ? "true" : undefined}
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
                            className="h-4 w-4 rounded border-input accent-brand cursor-pointer"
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
                              className="line-clamp-2 font-medium leading-5 text-foreground underline-offset-4 hover:text-brand hover:underline break-words"
                            >
                              {job.title}
                            </Link>
                            {job.posting_count > 1 ? (
                              <Badge variant="secondary" className="gap-1">
                                <Layers className="h-3 w-3" strokeWidth={1.5} />
                                {job.posting_count} sources
                              </Badge>
                            ) : null}
                            {job.is_repost ? <Badge variant="muted">Repost</Badge> : null}
                          </div>
                          <p className="mt-0.5 truncate text-xs text-muted-foreground">
                            <span className="text-foreground-secondary">
                              {job.company_name ?? "Unknown company"}
                            </span>
                            {job.seniority ? ` · ${formatSentenceWord(job.seniority)}` : ""}
                          </p>
                        </div>
                      </div>
                    </TableCell>
                    <TableCell className="min-w-0">
                      <div className="space-y-1">
                        <p className="truncate text-sm text-foreground-secondary" title={locSummary}>
                          {locSummary}
                        </p>
                        {job.work_mode ? (
                          <Badge variant="outline" className="capitalize">
                            {job.work_mode}
                          </Badge>
                        ) : null}
                      </div>
                    </TableCell>
                    <TableCell className="min-w-0">
                      <div className="space-y-1">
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
                        {signalHint ? (
                          <p className="truncate text-xs text-muted-foreground" title={signalHint}>
                            {signalHint}
                          </p>
                        ) : null}
                      </div>
                    </TableCell>
                    <TableCell
                      className="hidden xl:table-cell truncate font-mono text-xs tabular-nums text-muted-foreground"
                      title={formatAbsoluteTime(job.first_seen_at)}
                    >
                      {formatCompactRelativeTime(job.first_seen_at)}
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
                              <Send className="h-3.5 w-3.5" strokeWidth={1.5} />
                            )}
                            Apply
                          </Button>
                        )}
                        {canReject ? (
                          <Button
                            variant="ghost"
                            size="sm"
                            title="Mark as rejected"
                            aria-label={`Reject ${job.title}`}
                            disabled={isRejecting || bulkSetOverride.isPending}
                            onClick={() => void handleQuickReject(job)}
                            className="px-2 xl:px-2.5 text-muted-foreground hover:bg-status-danger-bg hover:text-status-danger"
                          >
                            {isRejecting ? (
                              <Loader2 className="h-3.5 w-3.5 animate-spin" />
                            ) : (
                              <ThumbsDown className="h-3.5 w-3.5" strokeWidth={1.5} />
                            )}
                            <span className="hidden xl:inline">Reject</span>
                          </Button>
                        ) : null}
                        <Button asChild variant="outline" size="sm" className="px-2.5">
                          <Link to={`/jobs/${job.id}`} aria-label={`View ${job.title}`}>
                            View
                            <ArrowUpRight className="h-3.5 w-3.5" strokeWidth={1.5} />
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
