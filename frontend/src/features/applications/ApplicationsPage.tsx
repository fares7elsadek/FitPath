import {
  AlertTriangle,
  ArrowUpRight,
  CalendarClock,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  ClipboardList,
  EyeOff,
  Kanban,
  Link2,
  Loader2,
  PanelLeftClose,
  PanelLeftOpen,
  Plus,
  Search,
  Settings2,
  Table as TableIcon,
  X,
} from "lucide-react";
import { useEffect, useMemo, useRef, useState, type FormEvent, type MouseEvent } from "react";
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
import { formatAbsoluteTime, formatCompactRelativeTime } from "@/lib/format";
import { useIsMobile } from "@/lib/use-media-query";
import { cn } from "@/lib/utils";

const DESKTOP_COLUMN_BATCH = 20;
const MOBILE_STAGE_PAGE_SIZE = 15;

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
  const [hideEmptyCols, setHideEmptyCols] = useState(false);
  const [collapsedCols, setCollapsedCols] = useState<Record<string, boolean>>({});
  const [columnLimits, setColumnLimits] = useState<Record<string, number>>({});
  const [mobileStage, setMobileStage] = useState<string | null>(null);
  const [mobileStagePage, setMobileStagePage] = useState(1);
  const [updatingAppIds, setUpdatingAppIds] = useState<Set<string>>(() => new Set());

  const boardScrollRef = useRef<HTMLDivElement | null>(null);
  const columnRefs = useRef<Record<string, HTMLDivElement | null>>({});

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

  const boardQuery = useApplicationsBoardQuery(showClosed, {
    refetchInterval: view === "board" ? 30_000 : false,
  });
  const listQuery = useApplicationsListQuery(
    {
      page,
      size: 20,
      status: statusFilter,
      q: queryParam || undefined,
      include_archived: showClosed,
    },
    { enabled: view === "table" },
  );

  const updateApp = useUpdateApplicationMutation();
  const createManual = useCreateManualApplicationMutation();
  const extractJobUrl = useExtractJobUrlMutation();

  useEffect(() => {
    setSearchText(queryParam);
  }, [queryParam]);

  useEffect(() => {
    const trimmed = searchText.trim();
    if (trimmed === queryParam) return;
    const timer = window.setTimeout(() => {
      setSearchParams(
        (prev) => {
          const next = new URLSearchParams(prev);
          if (trimmed) next.set("q", trimmed);
          else next.delete("q");
          next.set("page", "1");
          return next;
        },
        { replace: true },
      );
    }, 300);
    return () => window.clearTimeout(timer);
  }, [searchText, queryParam, setSearchParams]);

  useEffect(() => {
    setMobileStagePage(1);
  }, [mobileStage, searchText, showClosed]);

  async function handleFetchFromUrl() {
    if (extractJobUrl.isPending) return;
    const rawUrl = manualForm.job_url.trim();
    if (!rawUrl) {
      toast.error("Paste a job URL first");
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
    setSearchParams((prev) => {
      const next = new URLSearchParams(prev);
      if (!value) next.delete(key);
      else next.set(key, value);
      if (key !== "page") next.set("page", "1");
      return next;
    });
  }

  function openStageInTable(stage: ApplicationStatus) {
    setSearchParams((prev) => {
      const next = new URLSearchParams(prev);
      next.set("view", "table");
      next.set("status", stage);
      if (searchText.trim()) {
        next.set("q", searchText.trim());
      }
      next.set("page", "1");
      return next;
    });
  }

  async function handleQuickStatusChange(app: ApplicationSummary, nextStatus: ApplicationStatus) {
    if (nextStatus === app.status || updatingAppIds.has(app.id)) return;
    setUpdatingAppIds((prev) => new Set(prev).add(app.id));
    try {
      await updateApp.mutateAsync({
        applicationId: app.id,
        body: { status: nextStatus },
      });
      toast.success(`Moved ${app.job_title} to ${getStatusMeta(nextStatus).label}`);
    } catch (err) {
      toast.error(toUiError(err).message);
    } finally {
      setUpdatingAppIds((prev) => {
        const next = new Set(prev);
        next.delete(app.id);
        return next;
      });
    }
  }

  async function handleCreateManual(event: FormEvent) {
    event.preventDefault();
    if (createManual.isPending) return;
    if (!manualForm.company_name.trim() || !manualForm.job_title.trim()) {
      toast.error("Company name and job title are required");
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

  function scrollBoardBy(deltaX: number) {
    const el = boardScrollRef.current;
    if (!el || typeof el.scrollBy !== "function") return;
    el.scrollBy({ left: deltaX, behavior: "smooth" });
  }

  function jumpToColumn(colValue: string) {
    setCollapsedCols((prev) => ({ ...prev, [colValue]: false }));
    window.requestAnimationFrame(() => {
      const colEl = columnRefs.current[colValue];
      if (colEl && typeof colEl.scrollIntoView === "function") {
        colEl.scrollIntoView({ behavior: "smooth", inline: "start", block: "nearest" });
      }
    });
  }

  function toggleCollapseColumn(colValue: string) {
    setCollapsedCols((prev) => ({ ...prev, [colValue]: !prev[colValue] }));
  }

  function loadMoreInColumn(colValue: string) {
    setColumnLimits((prev) => ({
      ...prev,
      [colValue]: (prev[colValue] ?? DESKTOP_COLUMN_BATCH) + DESKTOP_COLUMN_BATCH,
    }));
  }

  function resetColumnLimit(colValue: string) {
    setColumnLimits((prev) => ({
      ...prev,
      [colValue]: DESKTOP_COLUMN_BATCH,
    }));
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
    const q = searchText.trim().toLowerCase();
    for (const item of boardQuery.data?.items ?? []) {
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

  const visibleDesktopColumns = useMemo(() => {
    if (!hideEmptyCols) return columns;
    const nonEmpty = columns.filter((col) => (groupedByStatus[col.value]?.length ?? 0) > 0);
    return nonEmpty.length > 0 ? nonEmpty : columns;
  }, [columns, groupedByStatus, hideEmptyCols]);

  const resolvedMobileStage = useMemo(() => {
    if (mobileStage && (mobileStage === "all" || columns.some((c) => c.value === mobileStage))) {
      return mobileStage;
    }
    const firstNonEmpty = columns.find((col) => (groupedByStatus[col.value]?.length ?? 0) > 0);
    return firstNonEmpty?.value ?? columns[0]?.value ?? "preparing";
  }, [mobileStage, columns, groupedByStatus]);

  const mobileStageItems = useMemo(() => {
    if (resolvedMobileStage === "all") {
      return columns.flatMap((col) => groupedByStatus[col.value] ?? []);
    }
    return groupedByStatus[resolvedMobileStage] ?? [];
  }, [resolvedMobileStage, columns, groupedByStatus]);

  const mobileTotalPages = Math.max(1, Math.ceil(mobileStageItems.length / MOBILE_STAGE_PAGE_SIZE));
  const safeMobilePage = Math.min(mobileStagePage, mobileTotalPages);
  const mobilePagedItems = useMemo(() => {
    const start = (safeMobilePage - 1) * MOBILE_STAGE_PAGE_SIZE;
    return mobileStageItems.slice(start, start + MOBILE_STAGE_PAGE_SIZE);
  }, [mobileStageItems, safeMobilePage]);

  const currentMobileStageIndex = columns.findIndex((c) => c.value === resolvedMobileStage);

  const counts = boardQuery.data?.counts_by_status ?? {};
  const interviewTotal =
    (counts.screening ?? 0) +
    (counts.assessment ?? 0) +
    (counts.interview ?? 0) +
    (counts.final_interview ?? 0);
  const offersHired = (counts.offer ?? 0) + (counts.hired ?? 0);
  const overdueFollowUps = boardQuery.data?.overdue_follow_ups ?? 0;

  const filteredBoardTotal = useMemo(
    () => columns.reduce((acc, col) => acc + (groupedByStatus[col.value]?.length ?? 0), 0),
    [columns, groupedByStatus],
  );

  function renderApplicationCard(app: ApplicationSummary, showStageBadge = false) {
    const hasMetaChips =
      app.has_cv_yaml ||
      app.has_cover_letter_yaml ||
      app.interview_count > 0 ||
      Boolean(app.next_follow_up_at) ||
      showStageBadge;
    const timestamp = app.applied_at ?? app.status_changed_at;
    const isRowUpdating = updatingAppIds.has(app.id);

    return (
      <article
        key={app.id}
        className="fp-surface-interactive rounded-[10px] border border-border bg-card p-3 space-y-2.5 shadow-[0_1px_2px_rgba(22,24,23,0.03)] dark:shadow-none"
      >
        <div className="flex items-start gap-2.5">
          <CompanyLogo name={app.company_name} logoUrl={app.company_logo_url} size="sm" />
          <div className="min-w-0 flex-1">
            <Link
              to={`/applications/${app.id}`}
              className="line-clamp-2 text-[13.5px] font-medium leading-5 text-foreground hover:text-brand hover:underline break-words"
            >
              {app.job_title}
            </Link>
            <div className="mt-0.5 flex items-center justify-between gap-2 text-xs text-muted-foreground">
              <span className="min-w-0 truncate">
                {app.company_name}
                {app.location_summary ? ` · ${app.location_summary}` : ""}
              </span>
              {timestamp ? (
                <span
                  className="shrink-0 font-mono text-[11px] tabular-nums text-muted-foreground"
                  title={formatAbsoluteTime(timestamp)}
                >
                  {formatCompactRelativeTime(timestamp)}
                </span>
              ) : null}
            </div>
          </div>
        </div>

        {hasMetaChips ? (
          <div className="flex flex-wrap items-center gap-1.5 text-xs">
            {showStageBadge ? <ApplicationStatusBadge status={app.status} /> : null}
            {app.has_cv_yaml ? (
              <span className="inline-flex items-center gap-1 rounded-[5px] border border-border bg-surface-subtle px-1.5 py-0.5 font-mono text-[11px] text-foreground-secondary">
                <span aria-hidden="true" className="h-1.5 w-1.5 rounded-full bg-status-success" />
                CV
              </span>
            ) : null}
            {app.has_cover_letter_yaml ? (
              <span className="inline-flex items-center gap-1 rounded-[5px] border border-border bg-surface-subtle px-1.5 py-0.5 font-mono text-[11px] text-foreground-secondary">
                <span aria-hidden="true" className="h-1.5 w-1.5 rounded-full bg-status-info" />
                CL
              </span>
            ) : null}
            {app.interview_count > 0 ? (
              <Badge variant="secondary">
                {app.interview_count} round{app.interview_count > 1 ? "s" : ""}
              </Badge>
            ) : null}
            {app.next_follow_up_at ? (
              <span
                className="inline-flex items-center gap-1 font-mono text-[11px] text-status-warning"
                title={formatAbsoluteTime(app.next_follow_up_at)}
              >
                <CalendarClock className="h-3 w-3" strokeWidth={1.5} />
                {formatCompactRelativeTime(app.next_follow_up_at)}
              </span>
            ) : null}
          </div>
        ) : null}

        <div className="flex items-center justify-between gap-2 border-t border-border pt-2">
          <Select
            compact
            aria-label={`Move ${app.job_title} status`}
            value={app.status}
            disabled={isRowUpdating}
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
          <Button asChild variant="outline" size="sm" className="px-2.5">
            <Link to={`/applications/${app.id}`} aria-label={`Open ${app.job_title}`}>
              Open
              <ArrowUpRight className="h-3.5 w-3.5" strokeWidth={1.5} />
            </Link>
          </Button>
        </div>
      </article>
    );
  }

  return (
    <div className="space-y-5">
      <PageHeader
        title="Job Applications"
        description="Compile tailored RenderCV and cover letter PDFs and track every stage to offer"
        actions={
          <>
            <Button asChild variant="outline" size="sm">
              <Link to="/applications/settings">
                <Settings2 className="h-4 w-4" strokeWidth={1.5} />
                Prompt &amp; CV Settings
              </Link>
            </Button>
            <Button
              variant="brand"
              size="sm"
              onClick={() => {
                setExtractStatus(null);
                setManualOpen(true);
              }}
            >
              <Plus className="h-4 w-4" strokeWidth={1.5} />
              Add from link / manual
            </Button>
          </>
        }
      />

      {/* Funnel Ledger Strip */}
      {isMobile ? (
        <div className="no-scrollbar flex items-stretch gap-2 overflow-x-auto pb-0.5 -mx-1 px-1">
          {[
            { label: "Preparing", val: counts.preparing ?? 0, dot: null as string | null },
            { label: "Applied", val: counts.applied ?? 0, dot: null as string | null },
            {
              label: "Interviews",
              val: interviewTotal,
              dot: interviewTotal > 0 ? "bg-brand" : null,
            },
            {
              label: "Offers",
              val: offersHired,
              dot: offersHired > 0 ? "bg-status-success" : null,
            },
            {
              label: "Follow-ups",
              val: overdueFollowUps,
              dot: overdueFollowUps > 0 ? "bg-status-danger" : null,
            },
          ].map((kpi) => (
            <div
              key={kpi.label}
              className="flex min-w-[96px] shrink-0 flex-col rounded-[10px] border border-border bg-card px-3 py-2.5"
            >
              <span className="inline-flex items-center gap-1.5 text-xs text-muted-foreground">
                {kpi.dot ? (
                  <span aria-hidden="true" className={cn("h-1.5 w-1.5 rounded-full", kpi.dot)} />
                ) : null}
                {kpi.label}
              </span>
              <span className="mt-1 font-mono text-lg font-medium leading-none tabular-nums text-foreground">
                {boardQuery.isLoading ? "…" : kpi.val}
              </span>
            </div>
          ))}
        </div>
      ) : (
        <div className="grid grid-cols-5 gap-px overflow-hidden rounded-[14px] border border-border bg-border shadow-[0_1px_3px_rgba(22,24,23,0.03)] dark:shadow-none">
          {[
            { label: "Preparing", val: counts.preparing ?? 0, dot: null as string | null },
            { label: "Applied", val: counts.applied ?? 0, dot: null as string | null },
            {
              label: "In interview",
              val: interviewTotal,
              dot: interviewTotal > 0 ? "bg-brand" : null,
            },
            {
              label: "Offers & hired",
              val: offersHired,
              dot: offersHired > 0 ? "bg-status-success" : null,
            },
            {
              label: "Follow-ups due",
              val: overdueFollowUps,
              dot: overdueFollowUps > 0 ? "bg-status-danger" : null,
            },
          ].map((kpi) => (
            <div
              key={kpi.label}
              className="flex items-baseline justify-between gap-2 bg-card px-4 py-3.5"
            >
              <span className="inline-flex items-center gap-2 text-xs text-muted-foreground">
                {kpi.dot ? (
                  <span aria-hidden="true" className={cn("h-2 w-2 rounded-full", kpi.dot)} />
                ) : null}
                {kpi.label}
              </span>
              <span className="font-mono text-xl font-medium leading-none tabular-nums text-foreground">
                {boardQuery.isLoading ? "…" : kpi.val}
              </span>
            </div>
          ))}
        </div>
      )}

      {/* Controls Bar */}
      <div className="flex flex-col gap-2 sm:flex-row sm:flex-wrap sm:items-center sm:justify-between">
        <div className="flex flex-col gap-2 sm:flex-1 sm:flex-row sm:flex-wrap sm:items-center">
          <div className="relative w-full sm:max-w-xs sm:flex-1">
            <Search
              strokeWidth={1.5}
              className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground"
            />
            <Input
              value={searchText}
              onChange={(e) => setSearchText(e.target.value)}
              placeholder="Search applications"
              aria-label="Search applications"
              className="pl-9 pr-9"
            />
            {searchText ? (
              <button
                type="button"
                aria-label="Clear search"
                onClick={() => setSearchText("")}
                className="absolute right-2.5 top-1/2 -translate-y-1/2 rounded-[6px] p-1 text-muted-foreground hover:text-foreground cursor-pointer"
              >
                <X className="h-3.5 w-3.5" strokeWidth={1.5} />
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

            {view === "board" && !isMobile ? (
              <Button
                variant={hideEmptyCols ? "secondary" : "outline"}
                size="sm"
                onClick={() => setHideEmptyCols((prev) => !prev)}
              >
                <EyeOff className="h-3.5 w-3.5" strokeWidth={1.5} />
                {hideEmptyCols ? "Hiding empty" : "Hide empty"}
              </Button>
            ) : null}
          </div>
        </div>

        <div
          role="group"
          aria-label="Application view mode"
          className="inline-flex self-start rounded-[10px] border border-border bg-surface-subtle/75 p-1 sm:self-auto"
        >
          <button
            type="button"
            onClick={() => setParam("view", "board")}
            className={cn(
              "inline-flex min-h-9 sm:min-h-0 sm:h-7 items-center gap-1.5 rounded-[7px] px-2.5 text-xs transition-colors duration-150 cursor-pointer",
              view === "board"
                ? "fp-nav-active font-medium text-foreground"
                : "text-muted-foreground hover:text-foreground",
            )}
          >
            <Kanban className="h-3.5 w-3.5" strokeWidth={1.5} />
            Board
          </button>
          <button
            type="button"
            onClick={() => setParam("view", "table")}
            className={cn(
              "inline-flex min-h-9 sm:min-h-0 sm:h-7 items-center gap-1.5 rounded-[7px] px-2.5 text-xs transition-colors duration-150 cursor-pointer",
              view === "table"
                ? "fp-nav-active font-medium text-foreground"
                : "text-muted-foreground hover:text-foreground",
            )}
          >
            <TableIcon className="h-3.5 w-3.5" strokeWidth={1.5} />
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
            <Skeleton className="h-80 w-full" />
            <Skeleton className="h-80 w-full" />
            <Skeleton className="h-80 w-full" />
            <Skeleton className="h-80 w-full" />
          </div>
        ) : (boardQuery.data?.items.length ?? 0) === 0 ? (
          <Card className="p-4 sm:p-8">
            <EmptyState
              icon={<ClipboardList className="h-4 w-4" strokeWidth={1.5} />}
              title="No applications tracked yet"
              description="Open any relevant job in Discovered Jobs and click Prepare & Apply, or add an application from a link."
              action={
                <>
                  <Button asChild size="sm" variant="outline">
                    <Link to="/jobs">Browse Discovered Jobs</Link>
                  </Button>
                  <Button
                    variant="brand"
                    size="sm"
                    onClick={() => {
                      setExtractStatus(null);
                      setManualOpen(true);
                    }}
                  >
                    <Plus className="h-4 w-4" strokeWidth={1.5} />
                    Add from link / manual
                  </Button>
                </>
              }
            />
          </Card>
        ) : isMobile ? (
          /* Mobile Responsive Board (< 768px) */
          <div className="space-y-3">
            <div
              role="tablist"
              aria-label="Application stages"
              className="sticky top-[calc(3.25rem+env(safe-area-inset-top,0px))] z-20 -mx-4 border-y border-border bg-background/95 px-4 py-2 backdrop-blur-md"
            >
              <div className="no-scrollbar flex items-center gap-1.5 overflow-x-auto">
                <button
                  type="button"
                  role="tab"
                  aria-selected={resolvedMobileStage === "all"}
                  onClick={() => setMobileStage("all")}
                  className={cn(
                    "inline-flex min-h-9 shrink-0 items-center gap-1.5 rounded-[8px] border px-2.5 text-xs transition-colors duration-150 cursor-pointer",
                    resolvedMobileStage === "all"
                      ? "fp-nav-active border-brand-border font-medium text-foreground"
                      : "border-transparent bg-card text-muted-foreground",
                  )}
                >
                  All
                  <span className="font-mono text-[11px] tabular-nums text-muted-foreground">
                    {filteredBoardTotal}
                  </span>
                </button>
                {columns.map((col) => {
                  const count = groupedByStatus[col.value]?.length ?? 0;
                  const active = resolvedMobileStage === col.value;
                  return (
                    <button
                      key={col.value}
                      type="button"
                      role="tab"
                      aria-selected={active}
                      onClick={() => setMobileStage(col.value)}
                      className={cn(
                        "inline-flex min-h-9 shrink-0 items-center gap-1.5 rounded-[8px] border px-2.5 text-xs transition-colors duration-150 cursor-pointer",
                        active
                          ? "fp-nav-active border-brand-border font-medium text-foreground"
                          : "border-transparent bg-card text-muted-foreground",
                      )}
                    >
                      <span
                        aria-hidden="true"
                        className={cn("h-2 w-2 rounded-full", col.dotClass)}
                      />
                      {col.label}
                      <span className="font-mono text-[11px] tabular-nums text-muted-foreground">
                        {count}
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>

            <Card className="overflow-hidden">
              <div className="flex items-center justify-between gap-2 border-b border-border bg-surface-subtle/45 px-4 py-2.5">
                <div className="flex min-w-0 items-center gap-2">
                  {resolvedMobileStage !== "all" ? (
                    <span
                      aria-hidden="true"
                      className={cn(
                        "h-2 w-2 shrink-0 rounded-full",
                        getStatusMeta(resolvedMobileStage).dotClass,
                      )}
                    />
                  ) : null}
                  <div className="min-w-0">
                    <h2 className="truncate text-sm font-medium text-foreground">
                      {resolvedMobileStage === "all"
                        ? "All Applications"
                        : getStatusMeta(resolvedMobileStage).label}
                    </h2>
                    <p className="font-mono text-xs tabular-nums text-muted-foreground">
                      {mobileStageItems.length === 0
                        ? "0 applications"
                        : `Showing ${(safeMobilePage - 1) * MOBILE_STAGE_PAGE_SIZE + 1}–${Math.min(
                            safeMobilePage * MOBILE_STAGE_PAGE_SIZE,
                            mobileStageItems.length,
                          )} of ${mobileStageItems.length}`}
                    </p>
                  </div>
                </div>

                <div className="flex shrink-0 items-center gap-1">
                  {resolvedMobileStage !== "all" &&
                  mobileStageItems.length > MOBILE_STAGE_PAGE_SIZE ? (
                    <Button
                      variant="ghost"
                      size="sm"
                      className="px-2 text-xs"
                      onClick={() => openStageInTable(resolvedMobileStage as ApplicationStatus)}
                    >
                      <TableIcon className="h-3.5 w-3.5" strokeWidth={1.5} />
                      Table
                    </Button>
                  ) : null}
                  {resolvedMobileStage !== "all" ? (
                    <>
                      <Button
                        variant="outline"
                        size="icon"
                        className="h-9 w-9"
                        aria-label="Previous stage"
                        disabled={currentMobileStageIndex <= 0}
                        onClick={() => {
                          const prev = columns[currentMobileStageIndex - 1];
                          if (prev) setMobileStage(prev.value);
                        }}
                      >
                        <ChevronLeft className="h-4 w-4" strokeWidth={1.5} />
                      </Button>
                      <Button
                        variant="outline"
                        size="icon"
                        className="h-9 w-9"
                        aria-label="Next stage"
                        disabled={
                          currentMobileStageIndex < 0 ||
                          currentMobileStageIndex >= columns.length - 1
                        }
                        onClick={() => {
                          const next = columns[currentMobileStageIndex + 1];
                          if (next) setMobileStage(next.value);
                        }}
                      >
                        <ChevronRight className="h-4 w-4" strokeWidth={1.5} />
                      </Button>
                    </>
                  ) : null}
                </div>
              </div>

              {mobilePagedItems.length === 0 ? (
                <div className="px-4 py-10 text-center text-sm text-muted-foreground">
                  No applications in this stage
                  {searchText.trim() ? ` matching "${searchText.trim()}"` : ""}
                </div>
              ) : (
                <div className="space-y-2.5 p-3">
                  {mobilePagedItems.map((app) =>
                    renderApplicationCard(app, resolvedMobileStage === "all"),
                  )}
                </div>
              )}

              {mobileStageItems.length > MOBILE_STAGE_PAGE_SIZE ? (
                <PaginationBar
                  page={safeMobilePage}
                  pages={mobileTotalPages}
                  total={mobileStageItems.length}
                  onPageChange={(nextPage) => {
                    setMobileStagePage(nextPage);
                    try {
                      window.scrollTo?.({ top: 0, behavior: "smooth" });
                    } catch {
                      // ignore in jsdom
                    }
                  }}
                />
              ) : null}
            </Card>
          </div>
        ) : (
          /* Desktop Horizontal Kanban Board (>= 768px) */
          <div className="space-y-3">
            {/* Stage Quick-Jump Bar */}
            <div className="flex items-center justify-between gap-3 rounded-[12px] border border-border bg-card px-3 py-2">
              <div
                aria-label="Jump to board stage"
                className="no-scrollbar flex min-w-0 flex-1 items-center gap-1.5 overflow-x-auto"
              >
                {visibleDesktopColumns.map((col) => {
                  const count = groupedByStatus[col.value]?.length ?? 0;
                  const isCollapsed = Boolean(collapsedCols[col.value]);
                  return (
                    <button
                      key={col.value}
                      type="button"
                      onClick={() => jumpToColumn(col.value)}
                      className={cn(
                        "inline-flex h-7 shrink-0 items-center gap-1.5 rounded-[6px] border px-2.5 text-xs transition-colors duration-150 cursor-pointer",
                        count > 0
                          ? "border-border bg-surface-subtle/70 font-medium text-foreground hover:border-input hover:bg-surface-elevated"
                          : "border-transparent bg-transparent text-muted-foreground hover:bg-surface-subtle/50",
                        isCollapsed && "opacity-60",
                      )}
                    >
                      <span
                        aria-hidden="true"
                        className={cn("h-2 w-2 rounded-full", col.dotClass)}
                      />
                      <span>{col.label}</span>
                      <span className="font-mono tabular-nums text-muted-foreground">{count}</span>
                    </button>
                  );
                })}
              </div>

              <div className="flex shrink-0 items-center gap-1 border-l border-border pl-2">
                <Button
                  variant="ghost"
                  size="icon"
                  className="h-7 w-7"
                  aria-label="Scroll board left"
                  onClick={() => scrollBoardBy(-320)}
                >
                  <ChevronLeft className="h-4 w-4" strokeWidth={1.5} />
                </Button>
                <Button
                  variant="ghost"
                  size="icon"
                  className="h-7 w-7"
                  aria-label="Scroll board right"
                  onClick={() => scrollBoardBy(320)}
                >
                  <ChevronRight className="h-4 w-4" strokeWidth={1.5} />
                </Button>
              </div>
            </div>

            {/* Viewport-contained horizontal board frame */}
            <div
              ref={boardScrollRef}
              className="board-scroll flex h-[clamp(460px,calc(100dvh-20rem),720px)] snap-x snap-proximity gap-3 overflow-x-auto overflow-y-hidden pb-3"
            >
              {visibleDesktopColumns.map((col) => {
                const cards = groupedByStatus[col.value] ?? [];
                const isCollapsed = Boolean(collapsedCols[col.value]);
                const limit = columnLimits[col.value] ?? DESKTOP_COLUMN_BATCH;
                const visibleCards = cards.slice(0, limit);
                const remaining = Math.max(0, cards.length - visibleCards.length);

                if (isCollapsed) {
                  return (
                    <div
                      key={col.value}
                      ref={(el) => {
                        columnRefs.current[col.value] = el;
                      }}
                      className="flex h-full w-12 shrink-0 snap-start flex-col items-center rounded-[14px] border border-border bg-surface-subtle/55 py-3 transition-colors duration-150 hover:border-input hover:bg-surface-subtle"
                    >
                      <button
                        type="button"
                        onClick={() => toggleCollapseColumn(col.value)}
                        aria-label={`Expand ${col.label} column`}
                        title={`Expand ${col.label} (${cards.length})`}
                        className="flex h-full w-full flex-col items-center gap-2.5 cursor-pointer"
                      >
                        <PanelLeftOpen
                          className="h-4 w-4 shrink-0 text-muted-foreground"
                          strokeWidth={1.5}
                        />
                        <span
                          aria-hidden="true"
                          className={cn("h-2 w-2 shrink-0 rounded-full", col.dotClass)}
                        />
                        <span className="font-mono text-xs tabular-nums text-muted-foreground">
                          {cards.length}
                        </span>
                        <span className="mt-1 text-xs font-medium text-muted-foreground [writing-mode:vertical-rl]">
                          {col.label}
                        </span>
                      </button>
                    </div>
                  );
                }

                return (
                  <section
                    key={col.value}
                    ref={(el) => {
                      columnRefs.current[col.value] = el as HTMLDivElement | null;
                    }}
                    aria-label={`${col.label} stage`}
                    className="flex h-full min-h-0 w-80 shrink-0 snap-start flex-col overflow-hidden rounded-[14px] border border-border bg-surface-subtle/50"
                  >
                    {/* Column Header */}
                    <div className="flex shrink-0 items-center justify-between gap-2 border-b border-border bg-card px-3.5 py-2.5">
                      <div className="flex min-w-0 items-center gap-2">
                        <span
                          aria-hidden="true"
                          className={cn("h-2 w-2 shrink-0 rounded-full", col.dotClass)}
                        />
                        <span className="truncate text-sm font-medium text-foreground">
                          {col.label}
                        </span>
                        <span className="rounded-[5px] bg-surface-subtle px-1.5 py-0.5 font-mono text-[11px] leading-none tabular-nums text-muted-foreground">
                          {cards.length}
                        </span>
                      </div>
                      <div className="flex shrink-0 items-center gap-0.5">
                        {cards.length > DESKTOP_COLUMN_BATCH ? (
                          <Button
                            variant="ghost"
                            size="icon"
                            className="h-7 w-7 text-muted-foreground hover:text-foreground"
                            title={`View all ${cards.length} ${col.label} applications in Table`}
                            aria-label={`View ${col.label} in table`}
                            onClick={() => openStageInTable(col.value)}
                          >
                            <TableIcon className="h-3.5 w-3.5" strokeWidth={1.5} />
                          </Button>
                        ) : null}
                        <Button
                          variant="ghost"
                          size="icon"
                          className="h-7 w-7 text-muted-foreground hover:text-foreground"
                          title={`Collapse ${col.label}`}
                          aria-label={`Collapse ${col.label} column`}
                          onClick={() => toggleCollapseColumn(col.value)}
                        >
                          <PanelLeftClose className="h-3.5 w-3.5" strokeWidth={1.5} />
                        </Button>
                      </div>
                    </div>

                    {/* Independent Vertical Scroll Area */}
                    <div className="board-scroll flex-1 min-h-0 space-y-2.5 overflow-y-auto overscroll-y-contain p-2.5">
                      {visibleCards.length === 0 ? (
                        <div className="flex h-24 items-center justify-center rounded-[10px] border border-dashed border-border text-xs text-muted-foreground">
                          No roles in stage
                        </div>
                      ) : (
                        <>
                          {visibleCards.map((app) => renderApplicationCard(app))}

                          {remaining > 0 || limit > DESKTOP_COLUMN_BATCH ? (
                            <div className="space-y-2 rounded-[10px] border border-border bg-card p-2.5 text-center">
                              <p className="font-mono text-xs tabular-nums text-muted-foreground">
                                Showing{" "}
                                <span className="font-medium text-foreground">
                                  {visibleCards.length}
                                </span>{" "}
                                of <span className="font-medium text-foreground">{cards.length}</span>
                              </p>
                              <div className="flex flex-wrap items-center justify-center gap-1.5">
                                {remaining > 0 ? (
                                  <Button
                                    variant="outline"
                                    size="sm"
                                    className="h-7 px-2.5 text-xs"
                                    onClick={() => loadMoreInColumn(col.value)}
                                  >
                                    Load {Math.min(DESKTOP_COLUMN_BATCH, remaining)} more
                                  </Button>
                                ) : null}
                                {remaining > 0 ? (
                                  <Button
                                    variant="ghost"
                                    size="sm"
                                    className="h-7 px-2 text-xs text-brand"
                                    onClick={() => openStageInTable(col.value)}
                                  >
                                    Open in Table
                                  </Button>
                                ) : null}
                                {limit > DESKTOP_COLUMN_BATCH ? (
                                  <Button
                                    variant="ghost"
                                    size="sm"
                                    className="h-7 px-2 text-xs text-muted-foreground"
                                    onClick={() => resetColumnLimit(col.value)}
                                  >
                                    Show top {DESKTOP_COLUMN_BATCH}
                                  </Button>
                                ) : null}
                              </div>
                            </div>
                          ) : null}
                        </>
                      )}
                    </div>
                  </section>
                );
              })}
            </div>
          </div>
        )
      ) : listQuery.isError ? (
        <ErrorState
          title="Could not load applications list"
          description="Failed to fetch applications."
          onRetry={() => void listQuery.refetch()}
        />
      ) : (
        /* Table View */
        <Card className="relative overflow-hidden">
          {listQuery.isPlaceholderData && listQuery.isFetching ? (
            <div
              aria-hidden="true"
              className="fp-loading-bar absolute inset-x-0 top-0 z-10 h-0.5 overflow-hidden bg-surface-subtle"
            />
          ) : null}
          {listQuery.isLoading ? (
            <div className="space-y-3 p-4 sm:p-5">
              <Skeleton className="h-12 w-full" />
              <Skeleton className="h-12 w-full" />
            </div>
          ) : (listQuery.data?.items.length ?? 0) === 0 ? (
            <div className="p-4 sm:p-6">
              <EmptyState
                icon={<ClipboardList className="h-4 w-4" strokeWidth={1.5} />}
                title="No matching applications"
                description="Try clearing your filters or start an application from Discovered Jobs."
              />
            </div>
          ) : isMobile ? (
            <>
              <div className="space-y-2.5 p-3">
                {(listQuery.data?.items ?? []).map((app) => renderApplicationCard(app, true))}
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
                    <TableHead>Role &amp; company</TableHead>
                    <TableHead>Status</TableHead>
                    <TableHead>Documents</TableHead>
                    <TableHead>Applied</TableHead>
                    <TableHead>Follow-up</TableHead>
                    <TableHead className="text-right">Actions</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {(listQuery.data?.items ?? []).map((app) => {
                    const isRowUpdating = updatingAppIds.has(app.id);
                    return (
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
                                className="font-medium text-foreground hover:text-brand hover:underline"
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
                            disabled={isRowUpdating}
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
                          className="font-mono text-xs tabular-nums text-muted-foreground whitespace-nowrap"
                          title={formatAbsoluteTime(app.applied_at)}
                        >
                          {app.applied_at ? formatCompactRelativeTime(app.applied_at) : "—"}
                        </TableCell>
                        <TableCell
                          className="font-mono text-xs tabular-nums text-muted-foreground whitespace-nowrap"
                          title={formatAbsoluteTime(app.next_follow_up_at)}
                        >
                          {app.next_follow_up_at
                            ? formatCompactRelativeTime(app.next_follow_up_at)
                            : "—"}
                        </TableCell>
                        <TableCell className="text-right">
                          <Button asChild variant="outline" size="sm">
                            <Link
                              to={`/applications/${app.id}`}
                              aria-label={`Open ${app.job_title}`}
                            >
                              Open
                              <ArrowUpRight className="h-3.5 w-3.5" strokeWidth={1.5} />
                            </Link>
                          </Button>
                        </TableCell>
                      </TableRow>
                    );
                  })}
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
          if (createManual.isPending && !open) return;
          setManualOpen(open);
          if (!open) setExtractStatus(null);
        }}
      >
        <DialogContent className="max-w-xl">
          <DialogHeader>
            <DialogTitle>Add job from link or manually</DialogTitle>
            <DialogDescription>
              Paste an external job link to auto-fill details, or enter them manually if the site
              blocks automated fetching.
            </DialogDescription>
          </DialogHeader>
          <form onSubmit={(e) => void handleCreateManual(e)} className="space-y-4">
            <div className="space-y-1.5">
              <Label htmlFor="manual-url">Job URL</Label>
              <div className="flex flex-col gap-2 sm:flex-row">
                <Input
                  id="manual-url"
                  value={manualForm.job_url}
                  onChange={(e) => setManualForm({ ...manualForm, job_url: e.target.value })}
                  placeholder="https://company.com/jobs/..."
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
                    <Link2 className="h-4 w-4" strokeWidth={1.5} />
                  )}
                  {extractJobUrl.isPending ? "Fetching…" : "Fetch details"}
                </Button>
              </div>
            </div>

            {extractStatus ? (
              <div
                role="status"
                className={cn(
                  "flex items-start gap-2 rounded-[10px] border p-3 text-xs",
                  extractStatus.kind === "success"
                    ? "border-status-success-border bg-status-success-bg text-status-success"
                    : "border-status-warning-border bg-status-warning-bg text-status-warning",
                )}
              >
                {extractStatus.kind === "success" ? (
                  <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" strokeWidth={1.5} />
                ) : (
                  <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" strokeWidth={1.5} />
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
                  placeholder="Stripe"
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="manual-title">Job title</Label>
                <Input
                  id="manual-title"
                  required
                  value={manualForm.job_title}
                  onChange={(e) => setManualForm({ ...manualForm, job_title: e.target.value })}
                  placeholder="Backend Engineer"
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
                  placeholder="Remote / Berlin"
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
              <Label htmlFor="manual-jd">Job description (used for [job_description])</Label>
              <Textarea
                id="manual-jd"
                rows={6}
                value={manualForm.job_description}
                onChange={(e) =>
                  setManualForm({ ...manualForm, job_description: e.target.value })
                }
                placeholder="Paste the job description"
              />
            </div>

            <DialogFooter>
              <Button
                variant="outline"
                type="button"
                disabled={createManual.isPending}
                onClick={() => setManualOpen(false)}
              >
                Cancel
              </Button>
              <Button
                type="submit"
                variant="brand"
                disabled={createManual.isPending || extractJobUrl.isPending}
              >
                {createManual.isPending ? "Creating…" : "Create & Prepare"}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  );
}
