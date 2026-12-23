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
import { PageHeader } from "@/components/common/PageHeader";
import { PaginationBar } from "@/components/common/PaginationBar";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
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
import { cn } from "@/lib/utils";

export function ApplicationStatusBadge({ status }: { status: string }) {
  const meta = getStatusMeta(status);
  return <Badge variant={meta.badgeVariant}>{meta.label}</Badge>;
}

export function ApplicationsPage() {
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();

  const view = searchParams.get("view") === "table" ? "table" : "board";
  const showClosed = searchParams.get("closed") === "true";
  const statusFilter = (searchParams.get("status") as ApplicationStatus) || undefined;
  const page = Math.max(1, Number(searchParams.get("page") || "1") || 1);
  const queryParam = searchParams.get("q") || "";

  const [searchText, setSearchText] = useState(queryParam);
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

  return (
    <div className="space-y-6">
      <PageHeader
        title="Job Applications"
        description="Prepare tailored RenderCV & Cover Letter PDFs and track every application from Applied to Hired."
        actions={
          <div className="flex flex-wrap items-center gap-2">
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
          </div>
        }
      />

      {/* KPI Strip */}
      <div className="grid gap-3 grid-cols-2 sm:grid-cols-5">
        <KpiPill label="Preparing" value={counts.preparing ?? 0} tone="amber" />
        <KpiPill label="Applied" value={counts.applied ?? 0} tone="blue" />
        <KpiPill label="In Interview" value={interviewTotal} tone="default" />
        <KpiPill label="Offers / Hired" value={offersHired} tone="emerald" />
        <KpiPill
          label="Follow-ups Due"
          value={boardQuery.data?.overdue_follow_ups ?? 0}
          tone={(boardQuery.data?.overdue_follow_ups ?? 0) > 0 ? "red" : "muted"}
        />
      </div>

      {/* Controls Bar */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2 flex-1 min-w-[240px]">
          <div className="relative flex-1 max-w-xs">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
            <Input
              value={searchText}
              onChange={(e) => {
                setSearchText(e.target.value);
                if (view === "table") setParam("q", e.target.value.trim() || null);
              }}
              placeholder="Search role or company…"
              aria-label="Search applications"
              className="pl-9"
            />
          </div>

          {view === "table" ? (
            <select
              aria-label="Filter by status"
              value={statusFilter ?? ""}
              onChange={(e) => setParam("status", e.target.value || null)}
              className="h-9 rounded-md border border-input bg-card px-3 text-sm focus:outline-none focus:ring-2 focus:ring-ring"
            >
              <option value="">All statuses</option>
              {APPLICATION_STATUS_LIST.map((s) => (
                <option key={s.value} value={s.value}>
                  {s.label}
                </option>
              ))}
            </select>
          ) : null}

          <Button
            variant={showClosed ? "secondary" : "outline"}
            size="sm"
            onClick={() => setParam("closed", showClosed ? null : "true")}
          >
            {showClosed ? "Showing closed" : "Show closed / rejected"}
          </Button>
        </div>

        <div className="inline-flex rounded-md border border-border bg-card p-0.5">
          <button
            type="button"
            onClick={() => setParam("view", "board")}
            className={cn(
              "inline-flex items-center gap-1.5 rounded px-2.5 py-1 text-xs font-medium cursor-pointer",
              view === "board"
                ? "bg-primary text-primary-foreground"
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
              "inline-flex items-center gap-1.5 rounded px-2.5 py-1 text-xs font-medium cursor-pointer",
              view === "table"
                ? "bg-primary text-primary-foreground"
                : "text-muted-foreground hover:text-foreground",
            )}
          >
            <TableIcon className="h-3.5 w-3.5" />
            Table
          </button>
        </div>
      </div>

      {/* Kanban Board View */}
      {view === "board" ? (
        boardQuery.isLoading ? (
          <div className="grid gap-4 md:grid-cols-4">
            <Skeleton className="h-64 w-full" />
            <Skeleton className="h-64 w-full" />
            <Skeleton className="h-64 w-full" />
            <Skeleton className="h-64 w-full" />
          </div>
        ) : (boardQuery.data?.items.length ?? 0) === 0 ? (
          <Card className="p-8">
            <EmptyState
              icon={<ClipboardList className="h-5 w-5" />}
              title="No applications tracked yet"
              description="Open any relevant job in Discovered Jobs and click 'Prepare & Apply', or create a manual application."
              action={
                <div className="flex items-center gap-2">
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
                </div>
              }
            />
          </Card>
        ) : (
          <div className="flex gap-4 overflow-x-auto pb-4">
            {columns.map((col) => {
              const cards = groupedByStatus[col.value] ?? [];
              return (
                <div
                  key={col.value}
                  className="flex w-72 shrink-0 flex-col rounded-lg border border-border bg-card/60"
                >
                  <div className="flex items-center justify-between border-b border-border px-3 py-2.5">
                    <span className="text-sm font-medium">{col.label}</span>
                    <Badge variant="muted">{cards.length}</Badge>
                  </div>
                  <div className="flex-1 space-y-2.5 p-2.5">
                    {cards.length === 0 ? (
                      <p className="py-6 text-center text-xs text-muted-foreground">Empty</p>
                    ) : (
                      cards.map((app) => (
                        <div
                          key={app.id}
                          className="rounded-md border border-border bg-background p-3 shadow-xs space-y-2.5"
                        >
                          <div className="flex items-start gap-2.5">
                            <CompanyLogo
                              name={app.company_name}
                              logoUrl={app.company_logo_url}
                              size="sm"
                            />
                            <div className="min-w-0 flex-1">
                              <Link
                                to={`/applications/${app.id}`}
                                className="block truncate text-sm font-medium hover:underline"
                              >
                                {app.job_title}
                              </Link>
                              <p className="truncate text-xs text-muted-foreground">
                                {app.company_name}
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
                                className="inline-flex items-center gap-1 text-amber-500"
                                title={formatAbsoluteTime(app.next_follow_up_at)}
                              >
                                <CalendarClock className="h-3 w-3" />
                                {formatRelativeTime(app.next_follow_up_at)}
                              </span>
                            ) : null}
                          </div>

                          <div className="flex items-center justify-between gap-2 pt-1 border-t border-border/60">
                            <select
                              aria-label={`Move ${app.job_title} status`}
                              value={app.status}
                              disabled={updateApp.isPending}
                              onChange={(e) =>
                                void handleQuickStatusChange(
                                  app,
                                  e.target.value as ApplicationStatus,
                                )
                              }
                              className="h-7 flex-1 rounded border border-input bg-card px-2 text-xs focus:outline-none focus:ring-1 focus:ring-ring"
                            >
                              {APPLICATION_STATUS_LIST.map((opt) => (
                                <option key={opt.value} value={opt.value}>
                                  {opt.label}
                                </option>
                              ))}
                            </select>
                            <Button asChild variant="ghost" size="sm" className="h-7 px-2 text-xs">
                              <Link to={`/applications/${app.id}`}>
                                Open
                                <ArrowUpRight className="h-3 w-3" />
                              </Link>
                            </Button>
                          </div>
                        </div>
                      ))
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        )
      ) : (
        /* Table View (Excel replacement) */
        <Card className="overflow-hidden">
          {listQuery.isLoading ? (
            <div className="space-y-3 p-5">
              <Skeleton className="h-10 w-full" />
              <Skeleton className="h-10 w-full" />
            </div>
          ) : (listQuery.data?.items.length ?? 0) === 0 ? (
            <div className="p-6">
              <EmptyState
                icon={<ClipboardList className="h-5 w-5" />}
                title="No matching applications"
                description="Try clearing your filters or start an application from Discovered Jobs."
              />
            </div>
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
                          <div>
                            <Link
                              to={`/applications/${app.id}`}
                              className="font-medium hover:underline"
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
                        <select
                          aria-label={`Status for ${app.job_title}`}
                          value={app.status}
                          onChange={(e) =>
                            void handleQuickStatusChange(
                              app,
                              e.target.value as ApplicationStatus,
                            )
                          }
                          className="h-8 rounded-md border border-input bg-card px-2 text-xs"
                        >
                          {APPLICATION_STATUS_LIST.map((s) => (
                            <option key={s.value} value={s.value}>
                              {s.label}
                            </option>
                          ))}
                        </select>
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
                        className="text-xs text-muted-foreground"
                        title={formatAbsoluteTime(app.applied_at)}
                      >
                        {app.applied_at ? formatRelativeTime(app.applied_at) : "—"}
                      </TableCell>
                      <TableCell
                        className="text-xs text-muted-foreground"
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
        <DialogContent className="max-w-xl max-h-[90vh] overflow-y-auto">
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
              <div className="flex gap-2">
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
                  "flex items-start gap-2 rounded-md border p-3 text-xs",
                  extractStatus.kind === "success"
                    ? "border-emerald-500/40 bg-emerald-500/10 text-emerald-600 dark:text-emerald-400"
                    : "border-amber-500/40 bg-amber-500/10 text-amber-700 dark:text-amber-300",
                )}
              >
                {extractStatus.kind === "success" ? (
                  <CheckCircle2 className="h-4 w-4 shrink-0 mt-0.5" />
                ) : (
                  <AlertTriangle className="h-4 w-4 shrink-0 mt-0.5" />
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
                <select
                  id="manual-mode"
                  value={manualForm.work_mode}
                  onChange={(e) => setManualForm({ ...manualForm, work_mode: e.target.value })}
                  className="h-9 w-full rounded-md border border-input bg-card px-3 text-sm"
                >
                  <option value="">Not specified</option>
                  <option value="remote">Remote</option>
                  <option value="hybrid">Hybrid</option>
                  <option value="onsite">On-site</option>
                </select>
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

function KpiPill({
  label,
  value,
  tone,
}: {
  label: string;
  value: number;
  tone: "amber" | "blue" | "emerald" | "red" | "default" | "muted";
}) {
  const colors = {
    amber: "text-amber-500",
    blue: "text-sky-500",
    emerald: "text-emerald-500",
    red: "text-red-500",
    default: "text-foreground",
    muted: "text-muted-foreground",
  };
  return (
    <Card>
      <CardHeader className="pb-1 pt-3 px-4">
        <CardTitle className="text-[11px] font-medium uppercase tracking-wider text-muted-foreground">
          {label}
        </CardTitle>
      </CardHeader>
      <CardContent className="pb-3 px-4">
        <p className={cn("text-2xl font-semibold tracking-tight", colors[tone])}>{value}</p>
      </CardContent>
    </Card>
  );
}
