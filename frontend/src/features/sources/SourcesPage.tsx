import { ArrowUpRight, Clock, ListPlus, Loader2, Play, Plus, Radar, Trash2 } from "lucide-react";
import { useMemo, useState, type FormEvent, type MouseEvent } from "react";
import { Link, useNavigate, useSearchParams } from "react-router-dom";
import { toast } from "sonner";

import {
  useBulkUpdateScheduleMutation,
  useDeleteSourceMutation,
  useSourcesQuery,
  useSupportedProvidersQuery,
  useTriggerScanMutation,
  useUpdateSourceMutation,
} from "@/api/queries/sources";
import type { JobSource, ProviderKind } from "@/api/types";
import { ConfirmDialog } from "@/components/common/ConfirmDialog";
import { EmptyState } from "@/components/common/EmptyState";
import { ErrorState } from "@/components/common/ErrorState";
import { PageHeader } from "@/components/common/PageHeader";
import { PaginationBar } from "@/components/common/PaginationBar";
import { ProviderBadge, SourceHealthBadge } from "@/components/common/StatusBadges";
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
import { formatAbsoluteTime, formatCompactRelativeTime, formatInterval } from "@/lib/format";
import { ATS_PROVIDER_OPTIONS, SCAN_INTERVAL_PRESETS } from "@/lib/providers";
import { useIsCompactViewport } from "@/lib/use-media-query";
import { cn } from "@/lib/utils";

const ENABLED_FILTER_OPTIONS: Array<{ value: string; label: string }> = [
  { value: "all", label: "All statuses" },
  { value: "true", label: "Enabled only" },
  { value: "false", label: "Disabled / paused" },
];

export function SourcesPage() {
  const navigate = useNavigate();
  const isCompact = useIsCompactViewport();
  const [searchParams, setSearchParams] = useSearchParams();
  const page = Math.max(1, Number(searchParams.get("page") || "1") || 1);
  const enabledParam = searchParams.get("enabled") || "all";
  const providerParam = searchParams.get("provider_kind") || "all";
  const companyId = searchParams.get("company_id") || undefined;

  const enabledFilter =
    enabledParam === "true" ? true : enabledParam === "false" ? false : undefined;
  const providerFilter =
    providerParam !== "all" ? (providerParam as ProviderKind) : undefined;

  const providersQuery = useSupportedProvidersQuery();
  const providerFilterOptions = useMemo(() => {
    const items = providersQuery.data?.items;
    const options =
      items && items.length > 0
        ? items.map((item) => ({ value: item.provider_kind, label: item.display_name }))
        : ATS_PROVIDER_OPTIONS;
    return [{ value: "all", label: "All providers" }, ...options];
  }, [providersQuery.data]);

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
  const bulkUpdateSchedule = useBulkUpdateScheduleMutation();

  const [deleteTarget, setDeleteTarget] = useState<JobSource | null>(null);
  const [scheduleOpen, setScheduleOpen] = useState(false);
  const [bulkInterval, setBulkInterval] = useState("360");
  const [onlyEnabledSchedule, setOnlyEnabledSchedule] = useState(false);
  const [togglingIds, setTogglingIds] = useState<Set<string>>(() => new Set());
  const [scanningIds, setScanningIds] = useState<Set<string>>(() => new Set());

  function updateFilter(key: string, value: string) {
    setSearchParams((prev) => {
      const next = new URLSearchParams(prev);
      if (value === "all" || !value) {
        next.delete(key);
      } else {
        next.set(key, value);
      }
      next.set("page", "1");
      return next;
    });
  }

  function handlePageChange(nextPage: number) {
    setSearchParams((prev) => {
      const next = new URLSearchParams(prev);
      next.set("page", String(nextPage));
      return next;
    });
  }

  async function handleToggleEnabled(source: JobSource, nextEnabled: boolean) {
    if (togglingIds.has(source.id)) return;
    setTogglingIds((prev) => new Set(prev).add(source.id));
    try {
      await updateSource.mutateAsync({
        sourceId: source.id,
        body: { enabled: nextEnabled },
      });
      toast.success(
        nextEnabled ? `Enabled ${source.display_name}` : `Disabled ${source.display_name}`,
      );
    } catch (err) {
      toast.error(toUiError(err).message);
    } finally {
      setTogglingIds((prev) => {
        const next = new Set(prev);
        next.delete(source.id);
        return next;
      });
    }
  }

  async function handleScanNow(source: JobSource) {
    if (scanningIds.has(source.id)) return;
    setScanningIds((prev) => new Set(prev).add(source.id));
    try {
      const res = await triggerScan.mutateAsync(source.id);
      if (res.enqueued) {
        toast.success(`Scan queued for ${source.display_name}`);
      } else {
        toast.info(`Scan already queued for ${source.display_name}`);
      }
    } catch (err) {
      toast.error(toUiError(err).message);
    } finally {
      setScanningIds((prev) => {
        const next = new Set(prev);
        next.delete(source.id);
        return next;
      });
    }
  }

  async function handleConfirmDelete() {
    if (!deleteTarget || deleteSource.isPending) return;
    try {
      await deleteSource.mutateAsync(deleteTarget.id);
      toast.success(`Deleted ${deleteTarget.display_name}`);
      setDeleteTarget(null);
    } catch (err) {
      toast.error(toUiError(err).message);
    }
  }

  async function handleSaveGlobalSchedule(event: FormEvent) {
    event.preventDefault();
    if (bulkUpdateSchedule.isPending) return;
    const interval = Number.parseInt(bulkInterval, 10);
    if (Number.isNaN(interval) || interval < 15 || interval > 10080) {
      toast.error("Scan interval must be between 15 and 10,080 minutes");
      return;
    }
    try {
      const res = await bulkUpdateSchedule.mutateAsync({
        scan_interval_minutes: interval,
        only_enabled: onlyEnabledSchedule,
      });
      toast.success(
        `Updated periodic scan schedule to every ${formatInterval(res.scan_interval_minutes)} for ${
          res.updated_count
        } source${res.updated_count === 1 ? "" : "s"}`,
      );
      setScheduleOpen(false);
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
    <div className="space-y-5">
      <PageHeader
        title="Job Sources"
        description="Manage tracked ATS feeds, periodic scan schedules, and connector health"
        actions={
          <>
            <Button variant="outline" size="sm" onClick={() => setScheduleOpen(true)}>
              <Clock className="h-4 w-4" strokeWidth={1.5} />
              Schedule all
            </Button>
            <Button asChild variant="outline" size="sm">
              <Link to="/sources/new?mode=bulk">
                <ListPlus className="h-4 w-4" strokeWidth={1.5} />
                Bulk import
              </Link>
            </Button>
            <Button asChild variant="brand" size="sm">
              <Link to="/sources/new">
                <Plus className="h-4 w-4" strokeWidth={1.5} />
                Add source
              </Link>
            </Button>
          </>
        }
      />

      {/* Filters */}
      <div className="grid grid-cols-2 gap-2 sm:flex sm:flex-wrap sm:items-center">
        <Select
          aria-label="Filter by provider"
          value={providerParam}
          onChange={(e) => updateFilter("provider_kind", e.target.value)}
          wrapperClassName="w-full sm:w-auto"
        >
          {providerFilterOptions.map((opt) => (
            <option key={opt.value} value={opt.value}>
              {opt.label}
            </option>
          ))}
        </Select>

        <Select
          aria-label="Filter by enabled status"
          value={enabledParam}
          onChange={(e) => updateFilter("enabled", e.target.value)}
          wrapperClassName="w-full sm:w-auto"
        >
          {ENABLED_FILTER_OPTIONS.map((opt) => (
            <option key={opt.value} value={opt.value}>
              {opt.label}
            </option>
          ))}
        </Select>

        {providerParam !== "all" || enabledParam !== "all" || companyId ? (
          <Button
            variant="ghost"
            size="sm"
            className="col-span-2 sm:col-span-1"
            onClick={() => setSearchParams(new URLSearchParams())}
          >
            Reset filters
          </Button>
        ) : null}
      </div>

      {sourcesQuery.isError ? (
        <ErrorState
          title="Could not load job sources"
          description="Failed to fetch ATS source configurations."
          onRetry={() => void sourcesQuery.refetch()}
        />
      ) : (
        <Card className="relative overflow-hidden">
          {sourcesQuery.isPlaceholderData && sourcesQuery.isFetching ? (
            <div
              aria-hidden="true"
              className="fp-loading-bar absolute inset-x-0 top-0 z-10 h-0.5 overflow-hidden bg-surface-subtle"
            />
          ) : null}
          {sourcesQuery.isLoading ? (
            <div className="space-y-3 p-4 sm:p-5">
              <Skeleton className="h-14 w-full" />
              <Skeleton className="h-14 w-full" />
              <Skeleton className="h-14 w-full" />
            </div>
          ) : sources.length === 0 ? (
            <div className="p-4 sm:p-6">
              <EmptyState
                icon={<Radar className="h-4 w-4" strokeWidth={1.5} />}
                title="No job sources found"
                description={
                  providerParam !== "all" || enabledParam !== "all"
                    ? "No sources match the current filters."
                    : "Paste a careers page or ATS board URL (Greenhouse, Lever, Ashby, Workday, BambooHR, Breezy HR, iCIMS, Rippling, and more) to start automatic discovery."
                }
                action={
                  <Button asChild variant="brand" size="sm">
                    <Link to="/sources/new">
                      <Plus className="h-4 w-4" strokeWidth={1.5} />
                      Add source
                    </Link>
                  </Button>
                }
              />
            </div>
          ) : isCompact ? (
            /* Mobile & Tablet Card List (< 1024px) */
            <>
              <div
                className={cn(
                  "divide-y divide-border transition-opacity duration-150",
                  sourcesQuery.isPlaceholderData && sourcesQuery.isFetching && "opacity-60",
                )}
              >
                {sources.map((source) => {
                  const isToggling = togglingIds.has(source.id);
                  const isScanning = scanningIds.has(source.id);
                  return (
                    <article key={source.id} className="space-y-3 p-4">
                      <div className="flex items-start justify-between gap-3">
                        <div className="min-w-0 space-y-0.5">
                          <Link
                            to={`/sources/${source.id}`}
                            className="block text-sm font-medium text-foreground hover:text-brand hover:underline break-words"
                          >
                            {source.display_name}
                          </Link>
                          <p className="truncate font-mono text-xs text-muted-foreground">
                            {source.provider_key}
                          </p>
                        </div>
                        <Switch
                          aria-label={`Toggle ${source.display_name}`}
                          checked={source.enabled}
                          disabled={isToggling}
                          onCheckedChange={(checked) => void handleToggleEnabled(source, checked)}
                        />
                      </div>

                      <div className="flex flex-wrap items-center gap-1.5">
                        <ProviderBadge kind={source.provider_kind} />
                        <SourceHealthBadge source={source} />
                      </div>

                      <dl className="grid grid-cols-2 gap-2 rounded-[10px] border border-border bg-surface-subtle/45 p-2.5 text-xs sm:grid-cols-4">
                        <div>
                          <dt className="text-muted-foreground">Postings</dt>
                          <dd className="font-mono font-medium tabular-nums text-foreground">
                            {source.last_posting_count ?? "—"}
                          </dd>
                        </div>
                        <div>
                          <dt className="text-muted-foreground">Interval</dt>
                          <dd className="font-mono tabular-nums text-foreground">
                            {formatInterval(source.scan_interval_minutes)}
                          </dd>
                        </div>
                        <div>
                          <dt className="text-muted-foreground">Last success</dt>
                          <dd
                            className="truncate font-mono tabular-nums text-foreground-secondary"
                            title={formatAbsoluteTime(source.last_success_at)}
                          >
                            {formatCompactRelativeTime(source.last_success_at)}
                          </dd>
                        </div>
                        <div>
                          <dt className="text-muted-foreground">Next scan</dt>
                          <dd
                            className="truncate font-mono tabular-nums text-foreground-secondary"
                            title={formatAbsoluteTime(source.next_scan_at)}
                          >
                            {source.next_scan_at
                              ? formatCompactRelativeTime(source.next_scan_at)
                              : "—"}
                          </dd>
                        </div>
                      </dl>

                      <div className="flex items-center gap-2 pt-0.5">
                        <Button asChild variant="outline" size="sm" className="flex-1">
                          <Link
                            to={`/sources/${source.id}`}
                            aria-label={`View ${source.display_name}`}
                          >
                            View
                            <ArrowUpRight className="h-3.5 w-3.5" strokeWidth={1.5} />
                          </Link>
                        </Button>
                        <Button
                          variant="secondary"
                          size="sm"
                          className="flex-1"
                          aria-label={`Scan ${source.display_name} now`}
                          disabled={isScanning}
                          onClick={() => void handleScanNow(source)}
                        >
                          {isScanning ? (
                            <Loader2 className="h-3.5 w-3.5 animate-spin" />
                          ) : (
                            <Play className="h-3.5 w-3.5" strokeWidth={1.5} />
                          )}
                          {isScanning ? "Queuing…" : "Scan now"}
                        </Button>
                        <Button
                          variant="ghost"
                          size="icon"
                          aria-label={`Delete ${source.display_name}`}
                          onClick={() => setDeleteTarget(source)}
                        >
                          <Trash2
                            className="h-4 w-4 text-muted-foreground hover:text-destructive"
                            strokeWidth={1.5}
                          />
                        </Button>
                      </div>
                    </article>
                  );
                })}
              </div>

              <PaginationBar
                page={sourcesQuery.data?.page ?? 1}
                pages={sourcesQuery.data?.pages ?? 1}
                total={sourcesQuery.data?.total ?? 0}
                onPageChange={handlePageChange}
              />
            </>
          ) : (
            /* Desktop Ledger Table (>= 1024px) */
            <>
              <Table
                className={cn(
                  "transition-opacity duration-150",
                  sourcesQuery.isPlaceholderData && sourcesQuery.isFetching && "opacity-60",
                )}
              >
                <TableHeader>
                  <TableRow>
                    <TableHead>Source</TableHead>
                    <TableHead>Provider</TableHead>
                    <TableHead>Status</TableHead>
                    <TableHead>Interval</TableHead>
                    <TableHead>Last success</TableHead>
                    <TableHead>Next scan</TableHead>
                    <TableHead className="text-right">Postings</TableHead>
                    <TableHead>Enabled</TableHead>
                    <TableHead className="text-right">Actions</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {sources.map((source) => {
                    const isToggling = togglingIds.has(source.id);
                    const isScanning = scanningIds.has(source.id);
                    return (
                      <TableRow
                        key={source.id}
                        className="cursor-pointer"
                        onClick={(event) => handleRowClick(event, source.id)}
                      >
                        <TableCell>
                          <div className="flex flex-col">
                            <Link
                              to={`/sources/${source.id}`}
                              className="font-medium text-foreground underline-offset-4 hover:text-brand hover:underline"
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
                        <TableCell className="font-mono text-xs tabular-nums text-muted-foreground">
                          {formatInterval(source.scan_interval_minutes)}
                        </TableCell>
                        <TableCell
                          className="font-mono text-xs tabular-nums text-muted-foreground whitespace-nowrap"
                          title={formatAbsoluteTime(source.last_success_at)}
                        >
                          {formatCompactRelativeTime(source.last_success_at)}
                        </TableCell>
                        <TableCell
                          className="font-mono text-xs tabular-nums text-muted-foreground whitespace-nowrap"
                          title={formatAbsoluteTime(source.next_scan_at)}
                        >
                          {source.next_scan_at
                            ? formatCompactRelativeTime(source.next_scan_at)
                            : "—"}
                        </TableCell>
                        <TableCell className="text-right font-mono font-medium tabular-nums">
                          {source.last_posting_count ?? "—"}
                        </TableCell>
                        <TableCell>
                          <Switch
                            aria-label={`Toggle ${source.display_name}`}
                            checked={source.enabled}
                            disabled={isToggling}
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
                                <ArrowUpRight className="h-3.5 w-3.5" strokeWidth={1.5} />
                              </Link>
                            </Button>
                            <Button
                              variant="ghost"
                              size="icon"
                              title="Scan now"
                              aria-label={`Scan ${source.display_name} now`}
                              disabled={isScanning}
                              onClick={() => void handleScanNow(source)}
                            >
                              {isScanning ? (
                                <Loader2 className="h-4 w-4 animate-spin" />
                              ) : (
                                <Play className="h-4 w-4" strokeWidth={1.5} />
                              )}
                            </Button>
                            <Button
                              variant="ghost"
                              size="icon"
                              title="Delete source"
                              aria-label={`Delete ${source.display_name}`}
                              onClick={() => setDeleteTarget(source)}
                            >
                              <Trash2
                                className="h-4 w-4 text-muted-foreground hover:text-destructive"
                                strokeWidth={1.5}
                              />
                            </Button>
                          </div>
                        </TableCell>
                      </TableRow>
                    );
                  })}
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
      )}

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

      <Dialog
        open={scheduleOpen}
        onOpenChange={(open) => {
          if (bulkUpdateSchedule.isPending && !open) return;
          setScheduleOpen(open);
        }}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Periodic Schedule for All Sources</DialogTitle>
            <DialogDescription>
              Set how often the background worker scans your tracked job sources
            </DialogDescription>
          </DialogHeader>
          <form onSubmit={(e) => void handleSaveGlobalSchedule(e)} className="space-y-4">
            <div className="space-y-2">
              <Label>Quick presets</Label>
              <div className="flex flex-wrap gap-1.5">
                {SCAN_INTERVAL_PRESETS.map((preset) => (
                  <Button
                    key={preset.minutes}
                    type="button"
                    size="sm"
                    variant={bulkInterval === String(preset.minutes) ? "default" : "outline"}
                    onClick={() => setBulkInterval(String(preset.minutes))}
                  >
                    {preset.label}
                  </Button>
                ))}
              </div>
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="global-scan-interval">Scan interval (minutes, 15–10080)</Label>
              <Input
                id="global-scan-interval"
                type="number"
                min={15}
                max={10080}
                value={bulkInterval}
                onChange={(e) => setBulkInterval(e.target.value)}
                required
              />
            </div>

            <div className="flex items-center gap-3 rounded-[10px] border border-border bg-surface-subtle/45 p-3">
              <Switch
                id="schedule-only-enabled"
                checked={onlyEnabledSchedule}
                onCheckedChange={setOnlyEnabledSchedule}
              />
              <Label htmlFor="schedule-only-enabled" className="cursor-pointer text-sm">
                Update enabled sources only
              </Label>
            </div>

            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => setScheduleOpen(false)}>
                Cancel
              </Button>
              <Button type="submit" variant="brand" disabled={bulkUpdateSchedule.isPending}>
                {bulkUpdateSchedule.isPending ? "Updating…" : "Apply schedule"}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  );
}
