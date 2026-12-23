import {
  AlertTriangle,
  ArrowUpRight,
  CalendarClock,
  CheckCircle2,
  ClipboardList,
  FileText,
  Kanban,
  Link2,
  Loader2,
  Plus,
  Search,
  Settings2,
  Table as TableIcon,
  X,
} from "lucide-react";
import { useMemo, useState, type FormEvent, type MouseEvent } from "react";
import { Link, useNavigate, useSearchParams } from "react-router-dom";
import { toast } from "sonner";

import {
  useApplicationsBoardQuery,
  useApplicationsListQuery,
  useCreateManualApplicationMutation,
  useExtractJobUrlMutation,
  useUpdateApplicationMutation,
} from "@/api/queries/applications";
import type { ApplicationStatus, ApplicationSummary } from "@/api/types";
import { CompanyLogo } from "@/components/common/CompanyLogo";
import { EmptyState } from "@/components/common/EmptyState";
import { ErrorState } from "@/components/common/ErrorState";
import { PageHeader } from "@/components/common/PageHeader";
import { PaginationBar } from "@/components/common/PaginationBar";
import { StatCard } from "@/components/common/StatCard";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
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
import { Textarea } from "@/components/ui/textarea";
import {
  ACTIVE_BOARD_COLUMNS,
  APPLICATION_STATUS_LIST,
  CLOSED_STATUSES,
  getStatusMeta,
} from "@/features/applications/status-meta";
import { toUiError } from "@/lib/errors";
import { formatAbsoluteTime, formatRelativeTime } from "@/lib/format";
import { useIsMobile } from "@/lib/use-media-query";
import { cn } from "@/lib/utils";

export function ApplicationStatusBadge({ status }: { status: string }) {
  const meta = getStatusMeta(status);
  return <Badge variant={meta.badgeVariant}>{meta.label}</Badge>;
}

export function ApplicationsPage() {
  const navigate = useNavigate();
  const isMobile = useIsMobile();
  const [searchParams, setSearchParams] = useSearchParams();

  const view = searchParams.get("view") === "table" ? "table" : "board";
  const showClosed = searchParams.get("closed") === "true";
  const statusFilter = (searchParams.get("status") as ApplicationStatus) || undefined;
  const page = Math.max(1, Number(searchParams.get("page") || "1") || 1);
  const queryParam = searchParams.get("q") || "";

  const [searchText, setSearchText] = useState(queryParam);
  const [mobileStage, setMobileStage] = useState<string>("all");
  const [manualOpen, setManualOpen] = useState(false);
  const [manualForm, setManualForm] = useState({
    company_name: "",
    job_title: "",
    job_url: "",
    location_summary: "",
    work_mode: "",
    job_description: "",
  });
  const [extractStatus, setExtractStatus] = useState<{
    kind: "success" | "warning";
    message: string;
  } | null>(null);

  const boardQuery = useApplicationsBoardQuery(showClosed, { refetchInterval: 30_000 });
  const listQuery = useApplicationsListQuery({
    page,
    size: 20,
    status: statusFilter,
    q: queryParam || undefined,
    include_archived: showClosed,
  });

  const updateApp = useUpdateApplicationMutation();
  const createManual = useCreateManualApplicationMutation();
  const extractJobUrl = useExtractJobUrlMutation();

  async function handleFetchFromUrl() {
    const rawUrl = manualForm.job_url.trim();
    if (!rawUrl) {
      toast.error("Paste a job URL first.");
      return;
    }
    setExtractStatus(null);
    try {
      const res = await extractJobUrl.mutateAsync(rawUrl);
      setManualForm((prev) => ({
        ...prev,
        job_url: res.job_url || prev.job_url,
        company_name: res.company_name || prev.company_name,
        job_title: res.job_title || prev.job_title,
        location_summary: res.location_summary || prev.location_summary,
        work_mode: res.work_mode || prev.work_mode,
        job_description: res.job_description || prev.job_description,
      }));
      if (res.fetched && !res.partial) {
        setExtractStatus({
          kind: "success",
          message: `Extracted job details automatically (${res.source_method}). Review and click Create & Prepare.`,
        });
      } else {
        setExtractStatus({
          kind: "warning",
          message:
            res.warning ||
            "Could not extract all details from that link. Please enter the company name, job title, and job description manually below.",
        });
      }
    } catch (err) {
      setExtractStatus({
        kind: "warning",
        message: `${toUiError(err).message} You can still enter the company name, job title, and job description manually below.`,
      });
    }
  }

  function setParam(key: string, value: string | null) {
    const next = new URLSearchParams(searchParams);
    if (!value) next.delete(key);
    else next.set(key, value);
    if (key !== "page") next.set("page", "1");
    setSearchParams(next);
  }

  async function handleQuickStatusChange(app: ApplicationSummary, nextStatus: ApplicationStatus) {
    if (nextStatus === app.status) return;
    try {
      await updateApp.mutateAsync({
        applicationId: app.id,
        body: { status: nextStatus },
      });
      toast.success(`Moved ${app.job_title} to ${getStatusMeta(nextStatus).label}`);
    } catch (err) {
      toast.error(toUiError(err).message);
    }
  }

  async function handleCreateManual(event: FormEvent) {
    event.preventDefault();
    if (!manualForm.company_name.trim() || !manualForm.job_title.trim()) {
      toast.error("Company name and job title are required.");
      return;
    }
    try {
      const created = await createManual.mutateAsync({
        company_name: manualForm.company_name.trim(),
        job_title: manualForm.job_title.trim(),
        job_url: manualForm.job_url.trim() || null,
        location_summary: manualForm.location_summary.trim() || null,
        work_mode: manualForm.work_mode || null,
        job_description: manualForm.job_description,
        status: "preparing",
      });
      toast.success("Application created");
      setManualOpen(false);
      setExtractStatus(null);
      setManualForm({
        company_name: "",
        job_title: "",
        job_url: "",
        location_summary: "",
        work_mode: "",
        job_description: "",
      });
      navigate(`/applications/${created.id}`);
    } catch (err) {
      toast.error(toUiError(err).message);
    }
  }

  function handleRowClick(event: MouseEvent<HTMLTableRowElement>, appId: string) {
    const target = event.target as HTMLElement | null;
    if (target?.closest("a, button, select, input")) return;
    navigate(`/applications/${appId}`);
  }

  const columns = useMemo(
    () =>
      showClosed
        ? [...ACTIVE_BOARD_COLUMNS, ...CLOSED_STATUSES.filter((s) => s.value !== "archived")]
        : ACTIVE_BOARD_COLUMNS,
    [showClosed],
  );

  const groupedByStatus = useMemo(() => {
    const map: Record<string, ApplicationSummary[]> = {};
    for (const col of columns) map[col.value] = [];
    for (const item of boardQuery.data?.items ?? []) {
      const q = searchText.trim().toLowerCase();
      if (
        q &&
        !item.job_title.toLowerCase().includes(q) &&
        !item.company_name.toLowerCase().includes(q)
      ) {
        continue;
      }
      if (map[item.status]) {
        map[item.status].push(item);
      }
    }
    return map;
  }, [boardQuery.data, columns, searchText]);

  const counts = boardQuery.data?.counts_by_status ?? {};
  const interviewTotal =
    (counts.screening ?? 0) +
    (counts.assessment ?? 0) +
    (counts.interview ?? 0) +
    (counts.final_interview ?? 0);
  const offersHired = (counts.offer ?? 0) + (counts.hired ?? 0);
  const overdueFollowUps = boardQuery.data?.overdue_follow_ups ?? 0;

  const visibleMobileColumns = useMemo(() => {
    if (mobileStage !== "all") {
      return columns.filter((col) => col.value === mobileStage);
    }
    const nonEmpty = columns.filter((col) => (groupedByStatus[col.value]?.length ?? 0) > 0);
    return nonEmpty.length > 0 ? nonEmpty : columns.slice(0, 1);
  }, [columns, groupedByStatus, mobileStage]);

  function renderApplicationCard(app: ApplicationSummary) {
    return (
      <div
        key={app.id}
        className="rounded-xl border border-border/85 bg-card p-3.5 shadow-2xs space-y-3 transition-colors hover:border-primary/35"
      >
        <div className="flex items-start gap-2.5">
          <CompanyLogo name={app.company_name} logoUrl={app.company_logo_url} size="sm" />
          <div className="min-w-0 flex-1">
            <Link
              to={`/applications/${app.id}`}
              className="block font-display text-sm font-semibold leading-snug text-foreground hover:text-primary hover:underline break-words"
            >
              {app.job_title}
            </Link>
            <p className="truncate text-xs text-muted-foreground">
              {app.company_name}
              {app.location_summary ? ` · ${app.location_summary}` : ""}
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
          {app.has_cv_yaml ? (
            <Badge variant="success" className="gap-1 text-[10px]">
              <FileText className="h-2.5 w-2.5" />
              CV
            </Badge>
          ) : null}
          {app.has_cover_letter_yaml ? (
            <Badge variant="info" className="gap-1 text-[10px]">
              <FileText className="h-2.5 w-2.5" />
              CL
            </Badge>
          ) : null}
          {app.interview_count > 0 ? (
            <Badge variant="secondary" className="text-[10px]">
              {app.interview_count} round{app.interview_count > 1 ? "s" : ""}
            </Badge>
          ) : null}
          {app.next_follow_up_at ? (
            <span
              className="inline-flex items-center gap-1 font-medium text-status-warning"
              title={formatAbsoluteTime(app.next_follow_up_at)}
            >
              <CalendarClock className="h-3 w-3" />
              {formatRelativeTime(app.next_follow_up_at)}
            </span>
          ) : null}
        </div>

        <div className="flex items-center justify-between gap-2 border-t border-border/65 pt-2.5">
          <Select
            compact
            aria-label={`Move ${app.job_title} status`}
            value={app.status}
            disabled={updateApp.isPending}
            onChange={(e) =>
              void handleQuickStatusChange(app, e.target.value as ApplicationStatus)
            }
            wrapperClassName="flex-1 min-w-0"
          >
            {APPLICATION_STATUS_LIST.map((opt) => (
              <option key={opt.value} value={opt.value}>
                {opt.label}
              </option>
            ))}
          </Select>
          <Button asChild variant="outline" size="sm">
            <Link to={`/applications/${app.id}`} aria-label={`Open ${app.job_title}`}>
              Open
              <ArrowUpRight className="h-3.5 w-3.5" />
            </Link>
          </Button>
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-5">
      <PageHeader
        title="Job Applications"
        description="Prepare tailored RenderCV & Cover Letter PDFs and track every application from Applied to Hired."
        actions={
          <>
            <Button asChild variant="outline" size="sm">
              <Link to="/applications/settings">
                <Settings2 className="h-4 w-4" />
                Prompt &amp; CV Settings
              </Link>
            </Button>
            <Button
              size="sm"
              onClick={() => {
                setExtractStatus(null);
                setManualOpen(true);
              }}
            >
              <Plus className="h-4 w-4" />
              Add from link / manual
            </Button>
          </>
        }
      />

      {/* KPI Strip */}
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5">
        <StatCard
          compact
          label="Preparing"
          value={boardQuery.isLoading ? null : (counts.preparing ?? 0)}
          tone="warning"
        />
        <StatCard
          compact
          label="Applied"
          value={boardQuery.isLoading ? null : (counts.applied ?? 0)}
          tone="info"
        />
        <StatCard
          compact
          label="In Interview"
          value={boardQuery.isLoading ? null : interviewTotal}
          tone="primary"
        />
        <StatCard
          compact
          label="Offers / Hired"
          value={boardQuery.isLoading ? null : offersHired}
          tone="success"
        />
        <StatCard
          compact
          label="Follow-ups Due"
          value={boardQuery.isLoading ? null : overdueFollowUps}
          tone={overdueFollowUps > 0 ? "danger" : "muted"}
          className="col-span-2 sm:col-span-1"
        />
      </div>

      {/* Controls Bar */}
      <div className="flex flex-col gap-3 sm:flex-row sm:flex-wrap sm:items-center sm:justify-between">
        <div className="flex flex-col gap-2 sm:flex-1 sm:flex-row sm:flex-wrap sm:items-center">
          <div className="relative w-full sm:max-w-xs sm:flex-1">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
            <Input
              value={searchText}
              onChange={(e) => {
                setSearchText(e.target.value);
                if (view === "table") setParam("q", e.target.value.trim() || null);
              }}
              placeholder="Search role or company…"
              aria-label="Search applications"
              className="pl-9 pr-9"
            />
            {searchText ? (
              <button
                type="button"
                aria-label="Clear search"
                onClick={() => {
                  setSearchText("");
                  if (view === "table") setParam("q", null);
                }}
                className="absolute right-2.5 top-1/2 -translate-y-1/2 rounded-md p-1 text-muted-foreground hover:text-foreground cursor-pointer"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            ) : null}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {view === "table" ? (
              <Select
                aria-label="Filter by status"
                value={statusFilter ?? ""}
                onChange={(e) => setParam("status", e.target.value || null)}
                wrapperClassName="flex-1 sm:flex-initial"
              >
                <option value="">All statuses</option>
                {APPLICATION_STATUS_LIST.map((s) => (
                  <option key={s.value} value={s.value}>
                    {s.label}
                  </option>
                ))}
              </Select>
            ) : null}

            <Button
              variant={showClosed ? "secondary" : "outline"}
              size="sm"
              onClick={() => setParam("closed", showClosed ? null : "true")}
            >
              {showClosed ? "Showing closed" : "Show closed / rejected"}
            </Button>
          </div>
        </div>

        <div
          role="group"
          aria-label="Application view mode"
          className="inline-flex self-start rounded-lg border border-border bg-card p-1 sm:self-auto"
        >
          <button
            type="button"
            onClick={() => setParam("view", "board")}
            className={cn(
              "inline-flex min-h-9 sm:min-h-0 sm:h-7 items-center gap-1.5 rounded-md px-3 text-xs font-medium transition-colors cursor-pointer",
              view === "board"
                ? "bg-primary text-primary-foreground shadow-2xs"
                : "text-muted-foreground hover:text-foreground",
            )}
          >
            <Kanban className="h-3.5 w-3.5" />
            Board
          </button>
          <button
            type="button"
            onClick={() => setParam("view", "table")}
            className={cn(
              "inline-flex min-h-9 sm:min-h-0 sm:h-7 items-center gap-1.5 rounded-md px-3 text-xs font-medium transition-colors cursor-pointer",
              view === "table"
                ? "bg-primary text-primary-foreground shadow-2xs"
                : "text-muted-foreground hover:text-foreground",
            )}
          >
            <TableIcon className="h-3.5 w-3.5" />
            Table
          </button>
        </div>
      </div>

      {/* Board View */}
      {view === "board" ? (
        boardQuery.isError ? (
          <ErrorState
            title="Could not load applications board"
            description="Failed to fetch your application stages."
            onRetry={() => void boardQuery.refetch()}
          />
        ) : boardQuery.isLoading ? (
          <div className="grid gap-4 md:grid-cols-4">
            <Skeleton className="h-64 w-full" />
            <Skeleton className="h-64 w-full" />
            <Skeleton className="h-64 w-full" />
            <Skeleton className="h-64 w-full" />
          </div>
        ) : (boardQuery.data?.items.length ?? 0) === 0 ? (
          <Card className="p-4 sm:p-8">
            <EmptyState
              icon={<ClipboardList className="h-5 w-5" />}
              title="No applications tracked yet"
              description="Open any relevant job in Discovered Jobs and click 'Prepare & Apply', or create a manual application."
              action={
                <>
                  <Button asChild size="sm" variant="outline">
                    <Link to="/jobs">Browse Discovered Jobs</Link>
                  </Button>
                  <Button
                    size="sm"
                    onClick={() => {
                      setExtractStatus(null);
                      setManualOpen(true);
                    }}
                  >
                    <Plus className="h-4 w-4" />
                    Add from link / manual
                  </Button>
                </>
              }
            />
          </Card>
        ) : isMobile ? (
          /* Mobile Stage-Filtered Board (< 768px) */
          <div className="space-y-4">
            <div className="no-scrollbar flex items-center gap-1.5 overflow-x-auto pb-1 -mx-1 px-1">
              <button
                type="button"
                onClick={() => setMobileStage("all")}
                className={cn(
                  "inline-flex min-h-9 shrink-0 items-center gap-1.5 rounded-full px-3 text-xs font-medium transition-colors cursor-pointer",
                  mobileStage === "all"
                    ? "bg-primary text-primary-foreground"
                    : "border border-border bg-card text-muted-foreground",
                )}
              >
                All active
                <span className="tabular-nums opacity-80">
                  {boardQuery.data?.items.length ?? 0}
                </span>
              </button>
              {columns.map((col) => {
                const count = groupedByStatus[col.value]?.length ?? 0;
                const active = mobileStage === col.value;
                return (
                  <button
                    key={col.value}
                    type="button"
                    onClick={() => setMobileStage(col.value)}
                    className={cn(
                      "inline-flex min-h-9 shrink-0 items-center gap-1.5 rounded-full px-3 text-xs font-medium transition-colors cursor-pointer",
                      active
                        ? "bg-primary text-primary-foreground"
                        : "border border-border bg-card text-muted-foreground",
                    )}
                  >
                    {col.label}
                    <span className="tabular-nums opacity-80">{count}</span>
                  </button>
                );
              })}
            </div>

            <div className="space-y-4">
              {visibleMobileColumns.map((col) => {
                const cards = groupedByStatus[col.value] ?? [];
                return (
                  <section key={col.value} className="space-y-2.5">
                    <div className="flex items-center justify-between px-1">
                      <h2 className="font-display text-sm font-semibold text-foreground">
                        {col.label}
                      </h2>
                      <Badge variant="muted" className="tabular-nums">
                        {cards.length}
                      </Badge>
                    </div>
                    {cards.length === 0 ? (
                      <div className="rounded-xl border border-dashed border-border py-6 text-center text-xs text-muted-foreground">
                        No applications in {col.label}
                      </div>
                    ) : (
                      <div className="space-y-2.5">{cards.map(renderApplicationCard)}</div>
                    )}
                  </section>
                );
              })}
            </div>
          </div>
        ) : (
          /* Desktop Kanban Board (>= 768px) */
          <div className="flex snap-x snap-mandatory gap-4 overflow-x-auto pb-4">
            {columns.map((col) => {
              const cards = groupedByStatus[col.value] ?? [];
              return (
                <div
                  key={col.value}
                  className="flex w-76 shrink-0 snap-start flex-col rounded-xl border border-border/80 bg-surface-subtle/50"
                >
                  <div className="flex items-center justify-between border-b border-border/80 px-3.5 py-3">
                    <span className="font-display text-sm font-semibold">{col.label}</span>
                    <Badge variant="muted" className="tabular-nums">
                      {cards.length}
                    </Badge>
                  </div>
                  <div className="flex-1 space-y-2.5 p-2.5">
                    {cards.length === 0 ? (
                      <p className="py-8 text-center text-xs text-muted-foreground">Empty</p>
                    ) : (
                      cards.map(renderApplicationCard)
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        )
      ) : listQuery.isError ? (
        <ErrorState
          title="Could not load applications list"
          description="Failed to fetch applications."
          onRetry={() => void listQuery.refetch()}
        />
      ) : (
        /* Table View (Mobile cards below md, Table at md+) */
        <Card className="overflow-hidden">
          {listQuery.isLoading ? (
            <div className="space-y-3 p-4 sm:p-5">
              <Skeleton className="h-12 w-full" />
              <Skeleton className="h-12 w-full" />
            </div>
          ) : (listQuery.data?.items.length ?? 0) === 0 ? (
            <div className="p-4 sm:p-6">
              <EmptyState
                icon={<ClipboardList className="h-5 w-5" />}
                title="No matching applications"
                description="Try clearing your filters or start an application from Discovered Jobs."
              />
            </div>
          ) : isMobile ? (
            <>
              <div className="divide-y divide-border/80 p-3 space-y-3">
                {(listQuery.data?.items ?? []).map((app) => renderApplicationCard(app))}
              </div>
              <PaginationBar
                page={listQuery.data?.page ?? 1}
                pages={listQuery.data?.pages ?? 1}
                total={listQuery.data?.total ?? 0}
                onPageChange={(p) => setParam("page", String(p))}
              />
            </>
          ) : (
            <>
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Role &amp; Company</TableHead>
                    <TableHead>Status</TableHead>
                    <TableHead>Documents</TableHead>
                    <TableHead>Applied</TableHead>
                    <TableHead>Follow-up</TableHead>
                    <TableHead className="text-right">Actions</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {(listQuery.data?.items ?? []).map((app) => (
                    <TableRow
                      key={app.id}
                      className="cursor-pointer"
                      onClick={(event) => handleRowClick(event, app.id)}
                    >
                      <TableCell>
                        <div className="flex items-center gap-3">
                          <CompanyLogo
                            name={app.company_name}
                            logoUrl={app.company_logo_url}
                            size="md"
                          />
                          <div className="min-w-0">
                            <Link
                              to={`/applications/${app.id}`}
                              className="font-medium hover:text-primary hover:underline"
                            >
                              {app.job_title}
                            </Link>
                            <p className="text-xs text-muted-foreground">
                              {app.company_name}
                              {app.location_summary ? ` · ${app.location_summary}` : ""}
                            </p>
                          </div>
                        </div>
                      </TableCell>
                      <TableCell>
                        <Select
                          compact
                          aria-label={`Status for ${app.job_title}`}
                          value={app.status}
                          onChange={(e) =>
                            void handleQuickStatusChange(
                              app,
                              e.target.value as ApplicationStatus,
                            )
                          }
                        >
                          {APPLICATION_STATUS_LIST.map((s) => (
                            <option key={s.value} value={s.value}>
                              {s.label}
                            </option>
                          ))}
                        </Select>
                      </TableCell>
                      <TableCell>
                        <div className="flex items-center gap-1.5">
                          <Badge variant={app.has_cv_yaml ? "success" : "muted"}>
                            {app.has_cv_yaml ? "CV ready" : "No CV"}
                          </Badge>
                          <Badge variant={app.has_cover_letter_yaml ? "info" : "muted"}>
                            {app.has_cover_letter_yaml ? "CL ready" : "No CL"}
                          </Badge>
                        </div>
                      </TableCell>
                      <TableCell
                        className="text-xs tabular-nums text-muted-foreground whitespace-nowrap"
                        title={formatAbsoluteTime(app.applied_at)}
                      >
                        {app.applied_at ? formatRelativeTime(app.applied_at) : "—"}
                      </TableCell>
                      <TableCell
                        className="text-xs tabular-nums text-muted-foreground whitespace-nowrap"
                        title={formatAbsoluteTime(app.next_follow_up_at)}
                      >
                        {app.next_follow_up_at ? formatRelativeTime(app.next_follow_up_at) : "—"}
                      </TableCell>
                      <TableCell className="text-right">
                        <Button asChild variant="outline" size="sm">
                          <Link
                            to={`/applications/${app.id}`}
                            aria-label={`Open ${app.job_title}`}
                          >
                            Open
                            <ArrowUpRight className="h-3.5 w-3.5" />
                          </Link>
                        </Button>
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
              <PaginationBar
                page={listQuery.data?.page ?? 1}
                pages={listQuery.data?.pages ?? 1}
                total={listQuery.data?.total ?? 0}
                onPageChange={(p) => setParam("page", String(p))}
              />
            </>
          )}
        </Card>
      )}

      {/* Add from Link / Manual Application Dialog */}
      <Dialog
        open={manualOpen}
        onOpenChange={(open) => {
          setManualOpen(open);
          if (!open) setExtractStatus(null);
        }}
      >
        <DialogContent className="max-w-xl">
          <DialogHeader>
            <DialogTitle>Add Job from Link or Manually</DialogTitle>
            <DialogDescription>
              Paste any external job link (LinkedIn, company career page, Greenhouse, Lever, Ashby)
              to auto-fill the details, or enter them manually if the site blocks fetching.
            </DialogDescription>
          </DialogHeader>
          <form onSubmit={(e) => void handleCreateManual(e)} className="space-y-4">
            {/* Step 1: Paste URL & Fetch */}
            <div className="space-y-1.5">
              <Label htmlFor="manual-url">Job URL</Label>
              <div className="flex flex-col gap-2 sm:flex-row">
                <Input
                  id="manual-url"
                  value={manualForm.job_url}
                  onChange={(e) => setManualForm({ ...manualForm, job_url: e.target.value })}
                  placeholder="https://www.linkedin.com/jobs/view/... or company careers URL"
                />
                <Button
                  type="button"
                  variant="secondary"
                  disabled={extractJobUrl.isPending || !manualForm.job_url.trim()}
                  onClick={() => void handleFetchFromUrl()}
                  className="shrink-0"
                >
                  {extractJobUrl.isPending ? (
                    <Loader2 className="h-4 w-4 animate-spin" />
                  ) : (
                    <Link2 className="h-4 w-4" />
                  )}
                  {extractJobUrl.isPending ? "Fetching…" : "Fetch details"}
                </Button>
              </div>
            </div>

            {extractStatus ? (
              <div
                role="status"
                className={cn(
                  "flex items-start gap-2 rounded-lg border p-3 text-xs",
                  extractStatus.kind === "success"
                    ? "border-status-success-border bg-status-success-bg text-status-success"
                    : "border-status-warning-border bg-status-warning-bg text-status-warning",
                )}
              >
                {extractStatus.kind === "success" ? (
                  <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" />
                ) : (
                  <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
                )}
                <span>{extractStatus.message}</span>
              </div>
            ) : null}

            <div className="grid gap-3 sm:grid-cols-2">
              <div className="space-y-1.5">
                <Label htmlFor="manual-company">Company</Label>
                <Input
                  id="manual-company"
                  required
                  value={manualForm.company_name}
                  onChange={(e) => setManualForm({ ...manualForm, company_name: e.target.value })}
                  placeholder="e.g. Stripe"
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="manual-title">Job title</Label>
                <Input
                  id="manual-title"
                  required
                  value={manualForm.job_title}
                  onChange={(e) => setManualForm({ ...manualForm, job_title: e.target.value })}
                  placeholder="e.g. Backend Engineer"
                />
              </div>
            </div>

            <div className="grid gap-3 sm:grid-cols-2">
              <div className="space-y-1.5">
                <Label htmlFor="manual-loc">Location (optional)</Label>
                <Input
                  id="manual-loc"
                  value={manualForm.location_summary}
                  onChange={(e) =>
                    setManualForm({ ...manualForm, location_summary: e.target.value })
                  }
                  placeholder="e.g. Remote / Berlin"
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="manual-mode">Work mode (optional)</Label>
                <Select
                  id="manual-mode"
                  value={manualForm.work_mode}
                  onChange={(e) => setManualForm({ ...manualForm, work_mode: e.target.value })}
                  wrapperClassName="w-full"
                >
                  <option value="">Not specified</option>
                  <option value="remote">Remote</option>
                  <option value="hybrid">Hybrid</option>
                  <option value="onsite">On-site</option>
                </Select>
              </div>
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="manual-jd">
                Job description (injected into [job_description] in your prompt)
              </Label>
              <Textarea
                id="manual-jd"
                rows={6}
                value={manualForm.job_description}
                onChange={(e) =>
                  setManualForm({ ...manualForm, job_description: e.target.value })
                }
                placeholder="Auto-filled on fetch, or paste the job description manually…"
              />
            </div>

            <DialogFooter>
              <Button variant="outline" type="button" onClick={() => setManualOpen(false)}>
                Cancel
              </Button>
              <Button type="submit" disabled={createManual.isPending}>
                {createManual.isPending ? "Creating…" : "Create & Prepare"}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  );
}
