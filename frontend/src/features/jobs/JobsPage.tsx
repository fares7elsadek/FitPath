import {
  ArrowUpRight,
  Briefcase,
  Layers,
  Search,
  Send,
  SlidersHorizontal,
} from "lucide-react";
import { useEffect, useState, type MouseEvent } from "react";
import { Link, useNavigate, useSearchParams } from "react-router-dom";
import { toast } from "sonner";

import { useStartApplicationFromJobMutation } from "@/api/queries/applications";
import { useJobsQuery, useJobStatsQuery } from "@/api/queries/jobs";
import type { FilterDecision, JobStatus, JobSummary } from "@/api/types";
import { CompanyLogo } from "@/components/common/CompanyLogo";
import { EmptyState } from "@/components/common/EmptyState";
import { PageHeader } from "@/components/common/PageHeader";
import { PaginationBar } from "@/components/common/PaginationBar";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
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
import { cn } from "@/lib/utils";

type DecisionTab = "relevant" | "needs_review" | "rejected" | "all";

const DECISION_TABS: Array<{ id: DecisionTab; label: string }> = [
  { id: "relevant", label: "Relevant" },
  { id: "needs_review", label: "Needs Review" },
  { id: "rejected", label: "Rejected" },
  { id: "all", label: "All" },
];

const REJECTION_RULE_OPTIONS = [
  { value: "", label: "All rejection reasons" },
  { value: "role_relevance", label: "Role relevance" },
  { value: "seniority", label: "Seniority" },
  { value: "employment_type", label: "Employment type" },
  { value: "location_and_work_mode", label: "Location / Visa / Remote scope" },
  { value: "experience", label: "Experience years" },
  { value: "tech_stack", label: "Tech stack" },
  { value: "spoken_language", label: "Spoken language" },
];

export function DecisionBadge({
  decision,
  hasOverride,
}: {
  decision: FilterDecision;
  hasOverride?: boolean;
}) {
  const styles: Record<FilterDecision, "success" | "warning" | "danger" | "muted"> = {
    relevant: "success",
    needs_review: "warning",
    rejected: "danger",
    pending: "muted",
  };
  const labels: Record<FilterDecision, string> = {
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

export function JobsPage() {
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();

  const tab = (searchParams.get("decision") as DecisionTab) || "relevant";
  const page = Math.max(1, Number(searchParams.get("page") || "1") || 1);
  const statusParam = (searchParams.get("status") as JobStatus) || "open";
  const workModeParam = searchParams.get("work_mode") || "";
  const rejectedByParam = searchParams.get("rejected_by") || "";
  const sortParam = (searchParams.get("sort") as "newest" | "company" | "title") || "newest";
  const urlQuery = searchParams.get("q") || "";

  const [searchInput, setSearchInput] = useState(urlQuery);

  useEffect(() => {
    setSearchInput(urlQuery);
  }, [urlQuery]);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      if (searchInput !== urlQuery) {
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
  const startApplication = useStartApplicationFromJobMutation();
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

  function handlePageChange(nextPage: number) {
    const next = new URLSearchParams(searchParams);
    next.set("page", String(nextPage));
    setSearchParams(next);
  }

  async function handleStartApply(jobId: string) {
    try {
      const res = await startApplication.mutateAsync(jobId);
      navigate(`/applications/${res.application_id}`);
    } catch (err) {
      toast.error(toUiError(err).message);
    }
  }

  function handleRowClick(event: MouseEvent<HTMLTableRowElement>, jobId: string) {
    const target = event.target as HTMLElement | null;
    if (target?.closest("a, button, input, select")) {
      return;
    }
    navigate(`/jobs/${jobId}`);
  }

  const jobs = jobsQuery.data?.items ?? [];
  const stats = statsQuery.data;

  function tabCount(id: DecisionTab): number | undefined {
    if (!stats) return undefined;
    if (id === "all") return stats.total_open;
    return stats.by_decision[id] ?? 0;
  }

  return (
    <div className="space-y-6">
      <PageHeader
        title="Discovered Jobs"
        description="Deduplicated canonical job postings filtered against your personal criteria."
        actions={
          <Button asChild variant="outline" size="sm">
            <Link to="/filters">
              <SlidersHorizontal className="h-4 w-4" />
              Filter settings
            </Link>
          </Button>
        }
      />

      {/* Decision Tabs */}
      <div className="flex flex-wrap items-center gap-2 border-b border-border pb-3">
        {DECISION_TABS.map((item) => {
          const active = tab === item.id;
          const count = tabCount(item.id);
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => updateParam("decision", item.id)}
              className={cn(
                "inline-flex items-center gap-2 rounded-md px-3 py-1.5 text-sm font-medium transition-colors cursor-pointer",
                active
                  ? "bg-primary text-primary-foreground"
                  : "bg-card text-muted-foreground border border-border hover:text-foreground",
              )}
            >
              <span>{item.label}</span>
              {count !== undefined ? (
                <span
                  className={cn(
                    "rounded-full px-1.5 py-0.2 text-xs",
                    active ? "bg-primary-foreground/20 text-primary-foreground" : "bg-muted",
                  )}
                >
                  {count}
                </span>
              ) : null}
            </button>
          );
        })}
      </div>

      {/* Filters toolbar */}
      <div className="flex flex-wrap items-center gap-3">
        <div className="relative min-w-[220px] flex-1 max-w-sm">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
          <Input
            value={searchInput}
            onChange={(e) => setSearchInput(e.target.value)}
            placeholder="Search job title or company…"
            aria-label="Search jobs"
            className="pl-9"
          />
        </div>

        <select
          aria-label="Filter by work mode"
          value={workModeParam}
          onChange={(e) => updateParam("work_mode", e.target.value)}
          className="h-9 rounded-md border border-input bg-card px-3 text-sm focus:outline-none focus:ring-2 focus:ring-ring"
        >
          <option value="">All work modes</option>
          <option value="remote">Remote</option>
          <option value="hybrid">Hybrid</option>
          <option value="onsite">On-site</option>
        </select>

        <select
          aria-label="Filter by status"
          value={statusParam}
          onChange={(e) => updateParam("status", e.target.value)}
          className="h-9 rounded-md border border-input bg-card px-3 text-sm focus:outline-none focus:ring-2 focus:ring-ring"
        >
          <option value="open">Open jobs</option>
          <option value="closed">Closed jobs</option>
        </select>

        {tab === "rejected" ? (
          <select
            aria-label="Filter by rejection rule"
            value={rejectedByParam}
            onChange={(e) => updateParam("rejected_by", e.target.value)}
            className="h-9 rounded-md border border-input bg-card px-3 text-sm focus:outline-none focus:ring-2 focus:ring-ring"
          >
            {REJECTION_RULE_OPTIONS.map((opt) => (
              <option key={opt.value} value={opt.value}>
                {opt.label}
              </option>
            ))}
          </select>
        ) : null}

        <select
          aria-label="Sort jobs"
          value={sortParam}
          onChange={(e) => updateParam("sort", e.target.value)}
          className="h-9 rounded-md border border-input bg-card px-3 text-sm focus:outline-none focus:ring-2 focus:ring-ring"
        >
          <option value="newest">Newest first</option>
          <option value="company">Company A–Z</option>
          <option value="title">Title A–Z</option>
        </select>
      </div>

      {/* Results table */}
      <Card className="overflow-hidden">
        {jobsQuery.isLoading ? (
          <div className="space-y-3 p-5">
            <Skeleton className="h-12 w-full" />
            <Skeleton className="h-12 w-full" />
            <Skeleton className="h-12 w-full" />
          </div>
        ) : jobs.length === 0 ? (
          <div className="p-6">
            <EmptyState
              icon={<Briefcase className="h-5 w-5" />}
              title="No jobs match this view"
              description={
                tab === "relevant"
                  ? "No relevant open jobs yet. Trigger a scan on your job sources or tune your filter settings."
                  : "Try adjusting your search or filter criteria."
              }
              action={
                <div className="flex items-center gap-2">
                  <Button asChild size="sm" variant="outline">
                    <Link to="/sources">Go to Job Sources</Link>
                  </Button>
                  <Button asChild size="sm">
                    <Link to="/filters">Edit Filter Settings</Link>
                  </Button>
                </div>
              }
            />
          </div>
        ) : (
          <>
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Role & Company</TableHead>
                  <TableHead>Location & Mode</TableHead>
                  <TableHead>Decision & Signals</TableHead>
                  <TableHead>Discovered</TableHead>
                  <TableHead className="text-right">Actions</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {jobs.map((job) => {
                  const rejectRules = job.rule_results.filter((r) => r.outcome === "reject");
                  const unknownRules = job.rule_results.filter((r) => r.outcome === "unknown");
                  return (
                    <TableRow
                      key={job.id}
                      className="cursor-pointer"
                      onClick={(event) => handleRowClick(event, job.id)}
                    >
                      <TableCell>
                        <div className="flex items-center gap-3">
                          <CompanyLogo
                            name={job.company_name ?? "Company"}
                            logoUrl={job.company_logo_url}
                            size="md"
                          />
                          <div className="min-w-0">
                            <div className="flex flex-wrap items-center gap-1.5">
                              <Link
                                to={`/jobs/${job.id}`}
                                className="font-medium underline-offset-4 hover:underline"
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
                            <p className="text-xs text-muted-foreground">
                              {job.company_name ?? "Unknown company"}
                              {job.seniority ? ` · ${job.seniority.replace("_", " ")}` : ""}
                            </p>
                          </div>
                        </div>
                      </TableCell>
                      <TableCell>
                        <div className="space-y-1">
                          <p className="text-sm">{formatLocationSummary(job)}</p>
                          {job.work_mode ? (
                            <Badge variant="outline" className="text-[10px] capitalize">
                              {job.work_mode}
                            </Badge>
                          ) : null}
                        </div>
                      </TableCell>
                      <TableCell>
                        <div className="space-y-1">
                          <DecisionBadge
                            decision={job.filter_decision}
                            hasOverride={job.has_override}
                          />
                          {rejectRules.length > 0 ? (
                            <p className="max-w-xs truncate text-xs text-muted-foreground">
                              {rejectRules.map((r) => r.rule.replace(/_/g, " ")).join(", ")}
                            </p>
                          ) : unknownRules.length > 0 && job.filter_decision === "needs_review" ? (
                            <p className="max-w-xs truncate text-xs text-muted-foreground">
                              Check:{" "}
                              {unknownRules.map((r) => r.rule.replace(/_/g, " ")).join(", ")}
                            </p>
                          ) : null}
                        </div>
                      </TableCell>
                      <TableCell
                        className="text-xs text-muted-foreground"
                        title={formatAbsoluteTime(job.first_seen_at)}
                      >
                        {formatRelativeTime(job.first_seen_at)}
                      </TableCell>
                      <TableCell className="text-right">
                        <div className="inline-flex items-center gap-1.5">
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
                              disabled={startApplication.isPending}
                              onClick={() => void handleStartApply(job.id)}
                            >
                              <Send className="h-3.5 w-3.5" />
                              Apply
                            </Button>
                          )}
                          <Button asChild variant="outline" size="sm">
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
    </div>
  );
}
