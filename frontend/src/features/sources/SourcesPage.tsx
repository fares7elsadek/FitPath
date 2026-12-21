import { ArrowUpRight, Play, Plus, Radar, Trash2 } from "lucide-react";
import { useState, type MouseEvent } from "react";
import { Link, useNavigate, useSearchParams } from "react-router-dom";
import { toast } from "sonner";

import {
  useDeleteSourceMutation,
  useSourcesQuery,
  useTriggerScanMutation,
  useUpdateSourceMutation,
} from "@/api/queries/sources";
import type { JobSource, ProviderKind } from "@/api/types";
import { ConfirmDialog } from "@/components/common/ConfirmDialog";
import { EmptyState } from "@/components/common/EmptyState";
import { PageHeader } from "@/components/common/PageHeader";
import { PaginationBar } from "@/components/common/PaginationBar";
import { ProviderBadge, SourceHealthBadge } from "@/components/common/StatusBadges";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { Switch } from "@/components/ui/switch";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { toUiError } from "@/lib/errors";
import { formatAbsoluteTime, formatInterval, formatRelativeTime } from "@/lib/format";

const PROVIDER_FILTER_OPTIONS: Array<{ value: string; label: string }> = [
  { value: "all", label: "All providers" },
  { value: "greenhouse", label: "Greenhouse" },
  { value: "lever", label: "Lever" },
  { value: "ashby", label: "Ashby" },
];

const ENABLED_FILTER_OPTIONS: Array<{ value: string; label: string }> = [
  { value: "all", label: "All statuses" },
  { value: "true", label: "Enabled only" },
  { value: "false", label: "Disabled / paused" },
];

export function SourcesPage() {
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const page = Math.max(1, Number(searchParams.get("page") || "1") || 1);
  const enabledParam = searchParams.get("enabled") || "all";
  const providerParam = searchParams.get("provider_kind") || "all";
  const companyId = searchParams.get("company_id") || undefined;

  const enabledFilter =
    enabledParam === "true" ? true : enabledParam === "false" ? false : undefined;
  const providerFilter =
    providerParam !== "all" ? (providerParam as ProviderKind) : undefined;

  const sourcesQuery = useSourcesQuery({
    page,
    size: 20,
    enabled: enabledFilter,
    provider_kind: providerFilter,
    company_id: companyId,
  });

  const updateSource = useUpdateSourceMutation();
  const deleteSource = useDeleteSourceMutation();
  const triggerScan = useTriggerScanMutation();
  const [deleteTarget, setDeleteTarget] = useState<JobSource | null>(null);

  function updateFilter(key: string, value: string) {
    const next = new URLSearchParams(searchParams);
    if (value === "all" || !value) {
      next.delete(key);
    } else {
      next.set(key, value);
    }
    next.set("page", "1");
    setSearchParams(next);
  }

  function handlePageChange(nextPage: number) {
    const next = new URLSearchParams(searchParams);
    next.set("page", String(nextPage));
    setSearchParams(next);
  }

  async function handleToggleEnabled(source: JobSource, nextEnabled: boolean) {
    try {
      await updateSource.mutateAsync({
        sourceId: source.id,
        body: { enabled: nextEnabled },
      });
      toast.success(
        nextEnabled
          ? `Enabled ${source.display_name}`
          : `Disabled ${source.display_name}`,
      );
    } catch (err) {
      toast.error(toUiError(err).message);
    }
  }

  async function handleScanNow(source: JobSource) {
    try {
      const res = await triggerScan.mutateAsync(source.id);
      if (res.enqueued) {
        toast.success(`Scan queued for ${source.display_name}`);
      } else {
        toast.info(`Scan already queued for ${source.display_name}`);
      }
    } catch (err) {
      toast.error(toUiError(err).message);
    }
  }

  async function handleConfirmDelete() {
    if (!deleteTarget) return;
    try {
      await deleteSource.mutateAsync(deleteTarget.id);
      toast.success(`Deleted ${deleteTarget.display_name}`);
      setDeleteTarget(null);
    } catch (err) {
      toast.error(toUiError(err).message);
    }
  }

  function handleRowClick(event: MouseEvent<HTMLTableRowElement>, sourceId: string) {
    const target = event.target as HTMLElement | null;
    if (target?.closest("a, button, input, select, textarea, [role='switch']")) {
      return;
    }
    navigate(`/sources/${sourceId}`);
  }

  const sources = sourcesQuery.data?.items ?? [];

  return (
    <div className="space-y-6">
      <PageHeader
        title="Job Sources"
        description="Manage tracked ATS boards, scan schedules, and background worker health."
        actions={
          <Button asChild size="sm">
            <Link to="/sources/new">
              <Plus className="h-4 w-4" />
              Add source
            </Link>
          </Button>
        }
      />

      {/* Filters */}
      <div className="flex flex-wrap items-center gap-3">
        <select
          aria-label="Filter by provider"
          value={providerParam}
          onChange={(e) => updateFilter("provider_kind", e.target.value)}
          className="h-9 rounded-md border border-input bg-card px-3 text-sm focus:outline-none focus:ring-2 focus:ring-ring"
        >
          {PROVIDER_FILTER_OPTIONS.map((opt) => (
            <option key={opt.value} value={opt.value}>
              {opt.label}
            </option>
          ))}
        </select>

        <select
          aria-label="Filter by enabled status"
          value={enabledParam}
          onChange={(e) => updateFilter("enabled", e.target.value)}
          className="h-9 rounded-md border border-input bg-card px-3 text-sm focus:outline-none focus:ring-2 focus:ring-ring"
        >
          {ENABLED_FILTER_OPTIONS.map((opt) => (
            <option key={opt.value} value={opt.value}>
              {opt.label}
            </option>
          ))}
        </select>

        {providerParam !== "all" || enabledParam !== "all" || companyId ? (
          <Button
            variant="ghost"
            size="sm"
            onClick={() => setSearchParams(new URLSearchParams())}
          >
            Reset filters
          </Button>
        ) : null}
      </div>

      <Card className="overflow-hidden">
        {sourcesQuery.isLoading ? (
          <div className="space-y-3 p-5">
            <Skeleton className="h-10 w-full" />
            <Skeleton className="h-10 w-full" />
            <Skeleton className="h-10 w-full" />
          </div>
        ) : sources.length === 0 ? (
          <div className="p-6">
            <EmptyState
              icon={<Radar className="h-5 w-5" />}
              title="No job sources found"
              description={
                providerParam !== "all" || enabledParam !== "all"
                  ? "No sources match the current filters."
                  : "Paste a Greenhouse, Lever, or Ashby careers URL to start automatic job discovery."
              }
              action={
                <Button asChild size="sm">
                  <Link to="/sources/new">
                    <Plus className="h-4 w-4" />
                    Add source
                  </Link>
                </Button>
              }
            />
          </div>
        ) : (
          <>
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Source</TableHead>
                  <TableHead>Provider</TableHead>
                  <TableHead>Status</TableHead>
                  <TableHead>Interval</TableHead>
                  <TableHead>Last Success</TableHead>
                  <TableHead>Next Scan</TableHead>
                  <TableHead>Postings</TableHead>
                  <TableHead>Enabled</TableHead>
                  <TableHead className="text-right">Actions</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {sources.map((source) => (
                  <TableRow
                    key={source.id}
                    className="cursor-pointer"
                    onClick={(event) => handleRowClick(event, source.id)}
                  >
                    <TableCell>
                      <div className="flex flex-col">
                        <Link
                          to={`/sources/${source.id}`}
                          className="font-medium underline-offset-4 hover:underline"
                        >
                          {source.display_name}
                        </Link>
                        <span className="font-mono text-xs text-muted-foreground">
                          {source.provider_key}
                        </span>
                      </div>
                    </TableCell>
                    <TableCell>
                      <ProviderBadge kind={source.provider_kind} />
                    </TableCell>
                    <TableCell>
                      <SourceHealthBadge source={source} />
                    </TableCell>
                    <TableCell className="text-xs text-muted-foreground">
                      {formatInterval(source.scan_interval_minutes)}
                    </TableCell>
                    <TableCell
                      className="text-xs text-muted-foreground"
                      title={formatAbsoluteTime(source.last_success_at)}
                    >
                      {formatRelativeTime(source.last_success_at)}
                    </TableCell>
                    <TableCell
                      className="text-xs text-muted-foreground"
                      title={formatAbsoluteTime(source.next_scan_at)}
                    >
                      {source.next_scan_at ? formatRelativeTime(source.next_scan_at) : "—"}
                    </TableCell>
                    <TableCell className="font-medium">
                      {source.last_posting_count ?? "—"}
                    </TableCell>
                    <TableCell>
                      <Switch
                        aria-label={`Toggle ${source.display_name}`}
                        checked={source.enabled}
                        disabled={updateSource.isPending}
                        onCheckedChange={(checked) => void handleToggleEnabled(source, checked)}
                      />
                    </TableCell>
                    <TableCell className="text-right">
                      <div className="inline-flex items-center gap-1">
                        <Button asChild variant="outline" size="sm">
                          <Link
                            to={`/sources/${source.id}`}
                            aria-label={`View ${source.display_name}`}
                          >
                            View
                            <ArrowUpRight className="h-3.5 w-3.5" />
                          </Link>
                        </Button>
                        <Button
                          variant="ghost"
                          size="icon"
                          title="Scan now"
                          aria-label={`Scan ${source.display_name} now`}
                          disabled={triggerScan.isPending}
                          onClick={() => void handleScanNow(source)}
                        >
                          <Play className="h-4 w-4" />
                        </Button>
                        <Button
                          variant="ghost"
                          size="icon"
                          title="Delete source"
                          aria-label={`Delete ${source.display_name}`}
                          onClick={() => setDeleteTarget(source)}
                        >
                          <Trash2 className="h-4 w-4 text-muted-foreground hover:text-destructive" />
                        </Button>
                      </div>
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>

            <PaginationBar
              page={sourcesQuery.data?.page ?? 1}
              pages={sourcesQuery.data?.pages ?? 1}
              total={sourcesQuery.data?.total ?? 0}
              onPageChange={handlePageChange}
            />
          </>
        )}
      </Card>

      <ConfirmDialog
        open={Boolean(deleteTarget)}
        onOpenChange={(open) => {
          if (!open) setDeleteTarget(null);
        }}
        title={`Delete ${deleteTarget?.display_name ?? "source"}?`}
        description="This permanently removes the job source and all of its scan run history."
        confirmLabel="Delete source"
        destructive
        isPending={deleteSource.isPending}
        onConfirm={() => void handleConfirmDelete()}
      />
    </div>
  );
}
