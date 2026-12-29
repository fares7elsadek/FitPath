import { zodResolver } from "@hookform/resolvers/zod";
import { ArrowUpRight, Building2, ExternalLink, Globe, Plus, Search, Trash2, X } from "lucide-react";
import { useEffect, useState, type MouseEvent } from "react";
import { useForm } from "react-hook-form";
import { Link, useNavigate, useSearchParams } from "react-router-dom";
import { toast } from "sonner";
import { z } from "zod";

import {
  useCompaniesQuery,
  useCreateCompanyMutation,
  useDeleteCompanyMutation,
} from "@/api/queries/companies";
import type { Company } from "@/api/types";
import { CompanyLogo } from "@/components/common/CompanyLogo";
import { ConfirmDialog } from "@/components/common/ConfirmDialog";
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
import { toUiError } from "@/lib/errors";
import { formatAbsoluteTime, formatCompactRelativeTime } from "@/lib/format";
import { useIsMobile } from "@/lib/use-media-query";
import { cn } from "@/lib/utils";

const createCompanySchema = z.object({
  name: z.string().trim().min(1, "Company name is required.").max(200),
  website_domain: z.string().trim().max(255).optional(),
  careers_url: z.string().trim().optional(),
  logo_url: z.string().trim().max(2048).optional(),
  notes: z.string().optional(),
});

type CreateCompanyForm = z.infer<typeof createCompanySchema>;

export function CompaniesPage() {
  const navigate = useNavigate();
  const isMobile = useIsMobile();
  const [searchParams, setSearchParams] = useSearchParams();
  const page = Math.max(1, Number(searchParams.get("page") || "1") || 1);
  const urlQuery = searchParams.get("q") || "";

  const [searchInput, setSearchInput] = useState(urlQuery);
  const [createOpen, setCreateOpen] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState<Company | null>(null);

  useEffect(() => {
    setSearchInput(urlQuery);
  }, [urlQuery]);

  // Functional searchParams update avoids clobbering concurrent navigation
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

  const companiesQuery = useCompaniesQuery({ page, size: 20, q: urlQuery });
  const createCompany = useCreateCompanyMutation();
  const deleteCompany = useDeleteCompanyMutation();

  const {
    register,
    handleSubmit,
    reset,
    setError,
    formState: { errors, isSubmitting },
  } = useForm<CreateCompanyForm>({
    resolver: zodResolver(createCompanySchema),
    defaultValues: { name: "", website_domain: "", careers_url: "", logo_url: "", notes: "" },
  });

  function handlePageChange(nextPage: number) {
    setSearchParams((prev) => {
      const next = new URLSearchParams(prev);
      next.set("page", String(nextPage));
      return next;
    });
  }

  async function onCreateSubmit(values: CreateCompanyForm) {
    try {
      const created = await createCompany.mutateAsync({
        name: values.name,
        website_domain: values.website_domain || null,
        careers_url: values.careers_url || null,
        logo_url: values.logo_url || null,
        notes: values.notes || null,
      });
      toast.success(`Created ${created.name}`);
      reset();
      setCreateOpen(false);
    } catch (err) {
      const ui = toUiError(err);
      if (ui.status === 409) {
        setError("name", { message: ui.message });
      } else {
        toast.error(ui.message);
      }
    }
  }

  async function handleConfirmDelete() {
    if (!deleteTarget || deleteCompany.isPending) return;
    try {
      await deleteCompany.mutateAsync(deleteTarget.id);
      toast.success(`Deleted ${deleteTarget.name}`);
      setDeleteTarget(null);
    } catch (err) {
      toast.error(toUiError(err).message);
    }
  }

  function handleRowClick(event: MouseEvent<HTMLTableRowElement>, companyId: string) {
    const target = event.target as HTMLElement | null;
    if (target?.closest("a, button, input, select, textarea")) {
      return;
    }
    navigate(`/companies/${companyId}`);
  }

  const companies = companiesQuery.data?.items ?? [];

  return (
    <div className="space-y-5">
      <PageHeader
        title="Companies"
        description="Track target companies, normalized domains, and aliases for job deduplication"
        actions={
          <Button variant="brand" size="sm" onClick={() => setCreateOpen(true)}>
            <Plus className="h-4 w-4" strokeWidth={1.5} />
            New company
          </Button>
        }
      />

      <div className="flex items-center gap-3">
        <div className="relative w-full sm:max-w-sm">
          <Search
            strokeWidth={1.5}
            className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground"
          />
          <Input
            value={searchInput}
            onChange={(e) => setSearchInput(e.target.value)}
            placeholder="Search companies"
            className="pl-9 pr-9"
            aria-label="Search companies"
          />
          {searchInput ? (
            <button
              type="button"
              aria-label="Clear search"
              onClick={() => setSearchInput("")}
              className="absolute right-2.5 top-1/2 -translate-y-1/2 rounded-md p-1 text-muted-foreground hover:text-foreground cursor-pointer"
            >
              <X className="h-3.5 w-3.5" strokeWidth={1.5} />
            </button>
          ) : null}
        </div>
      </div>

      {companiesQuery.isError ? (
        <ErrorState
          title="Could not load companies"
          description="Failed to fetch the company directory."
          onRetry={() => void companiesQuery.refetch()}
        />
      ) : (
        <Card className="relative overflow-hidden">
          {companiesQuery.isPlaceholderData && companiesQuery.isFetching ? (
            <div
              aria-hidden="true"
              className="fp-loading-bar absolute inset-x-0 top-0 z-10 h-0.5 overflow-hidden bg-surface-subtle"
            />
          ) : null}
          {companiesQuery.isLoading ? (
            <div className="space-y-3 p-4 sm:p-5">
              <Skeleton className="h-12 w-full" />
              <Skeleton className="h-12 w-full" />
              <Skeleton className="h-12 w-full" />
            </div>
          ) : companies.length === 0 ? (
            <div className="p-4 sm:p-6">
              <EmptyState
                icon={<Building2 className="h-4 w-4" strokeWidth={1.5} />}
                title={urlQuery ? "No matching companies" : "No companies yet"}
                description={
                  urlQuery
                    ? `No companies matched "${urlQuery}".`
                    : "Create a company manually or add a job source to auto-create one."
                }
                action={
                  !urlQuery ? (
                    <Button size="sm" onClick={() => setCreateOpen(true)}>
                      <Plus className="h-4 w-4" strokeWidth={1.5} />
                      New company
                    </Button>
                  ) : undefined
                }
              />
            </div>
          ) : isMobile ? (
            <>
              <div
                className={cn(
                  "divide-y divide-border transition-opacity duration-150",
                  companiesQuery.isPlaceholderData && companiesQuery.isFetching && "opacity-60",
                )}
              >
                {companies.map((company) => (
                  <article key={company.id} className="space-y-3 p-4">
                    <div className="flex items-start gap-3">
                      <CompanyLogo name={company.name} logoUrl={company.logo_url} size="md" />
                      <div className="min-w-0 flex-1">
                        <Link
                          to={`/companies/${company.id}`}
                          className="block text-sm font-medium text-foreground hover:text-brand hover:underline break-words"
                        >
                          {company.name}
                        </Link>
                        <p className="truncate font-mono text-xs text-muted-foreground">
                          {company.normalized_name}
                        </p>
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted-foreground">
                      {company.website_domain ? (
                        <span className="inline-flex items-center gap-1">
                          <Globe className="h-3.5 w-3.5 shrink-0" strokeWidth={1.5} />
                          {company.website_domain}
                        </span>
                      ) : null}
                      {company.careers_url ? (
                        <a
                          href={company.careers_url}
                          target="_blank"
                          rel="noreferrer"
                          className="inline-flex items-center gap-1 font-medium text-brand hover:underline"
                        >
                          Careers
                          <ExternalLink className="h-3 w-3" strokeWidth={1.5} />
                        </a>
                      ) : null}
                      <span
                        className="font-mono tabular-nums"
                        title={formatAbsoluteTime(company.created_at)}
                      >
                        Added {formatCompactRelativeTime(company.created_at)}
                      </span>
                    </div>

                    {company.aliases && company.aliases.length > 0 ? (
                      <div className="flex flex-wrap gap-1.5">
                        {company.aliases.slice(0, 4).map((a) => (
                          <Badge key={a.id} variant="secondary">
                            {a.alias}
                          </Badge>
                        ))}
                        {company.aliases.length > 4 ? (
                          <Badge variant="muted">+{company.aliases.length - 4}</Badge>
                        ) : null}
                      </div>
                    ) : null}

                    <div className="flex items-center gap-2 pt-0.5">
                      <Button asChild variant="outline" size="sm" className="flex-1">
                        <Link
                          to={`/companies/${company.id}`}
                          aria-label={`View ${company.name}`}
                        >
                          View
                          <ArrowUpRight className="h-3.5 w-3.5" strokeWidth={1.5} />
                        </Link>
                      </Button>
                      <Button
                        variant="ghost"
                        size="icon"
                        aria-label={`Delete ${company.name}`}
                        onClick={() => setDeleteTarget(company)}
                      >
                        <Trash2
                          className="h-4 w-4 text-muted-foreground hover:text-destructive"
                          strokeWidth={1.5}
                        />
                      </Button>
                    </div>
                  </article>
                ))}
              </div>

              <PaginationBar
                page={companiesQuery.data?.page ?? 1}
                pages={companiesQuery.data?.pages ?? 1}
                total={companiesQuery.data?.total ?? 0}
                onPageChange={handlePageChange}
              />
            </>
          ) : (
            <>
              <Table
                className={cn(
                  "transition-opacity duration-150",
                  companiesQuery.isPlaceholderData && companiesQuery.isFetching && "opacity-60",
                )}
              >
                <TableHeader>
                  <TableRow>
                    <TableHead>Name</TableHead>
                    <TableHead>Domain</TableHead>
                    <TableHead>Aliases</TableHead>
                    <TableHead>Careers</TableHead>
                    <TableHead>Created</TableHead>
                    <TableHead className="text-right">Actions</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {companies.map((company) => (
                    <TableRow
                      key={company.id}
                      className="cursor-pointer"
                      onClick={(event) => handleRowClick(event, company.id)}
                    >
                      <TableCell>
                        <div className="flex items-center gap-3">
                          <CompanyLogo name={company.name} logoUrl={company.logo_url} size="md" />
                          <div className="flex min-w-0 flex-col">
                            <Link
                              to={`/companies/${company.id}`}
                              className="font-medium text-foreground hover:text-brand hover:underline"
                            >
                              {company.name}
                            </Link>
                            <span className="font-mono text-xs text-muted-foreground">
                              {company.normalized_name}
                            </span>
                          </div>
                        </div>
                      </TableCell>
                      <TableCell className="text-muted-foreground">
                        {company.website_domain ?? "—"}
                      </TableCell>
                      <TableCell>
                        {company.aliases && company.aliases.length > 0 ? (
                          <div className="flex flex-wrap gap-1">
                            {company.aliases.slice(0, 3).map((a) => (
                              <Badge key={a.id} variant="secondary">
                                {a.alias}
                              </Badge>
                            ))}
                            {company.aliases.length > 3 ? (
                              <Badge variant="muted">+{company.aliases.length - 3}</Badge>
                            ) : null}
                          </div>
                        ) : (
                          <span className="text-muted-foreground">—</span>
                        )}
                      </TableCell>
                      <TableCell>
                        {company.careers_url ? (
                          <a
                            href={company.careers_url}
                            target="_blank"
                            rel="noreferrer"
                            className="inline-flex items-center gap-1 text-xs font-medium text-brand hover:underline"
                          >
                            Careers
                            <ExternalLink className="h-3 w-3" strokeWidth={1.5} />
                          </a>
                        ) : (
                          <span className="text-muted-foreground">—</span>
                        )}
                      </TableCell>
                      <TableCell
                        className="font-mono text-xs tabular-nums text-muted-foreground whitespace-nowrap"
                        title={formatAbsoluteTime(company.created_at)}
                      >
                        {formatCompactRelativeTime(company.created_at)}
                      </TableCell>
                      <TableCell className="text-right">
                        <div className="inline-flex items-center gap-1">
                          <Button asChild variant="outline" size="sm">
                            <Link
                              to={`/companies/${company.id}`}
                              aria-label={`View ${company.name}`}
                            >
                              View
                              <ArrowUpRight className="h-3.5 w-3.5" strokeWidth={1.5} />
                            </Link>
                          </Button>
                          <Button
                            variant="ghost"
                            size="icon"
                            aria-label={`Delete ${company.name}`}
                            onClick={() => setDeleteTarget(company)}
                          >
                            <Trash2
                              className="h-4 w-4 text-muted-foreground hover:text-destructive"
                              strokeWidth={1.5}
                            />
                          </Button>
                        </div>
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>

              <PaginationBar
                page={companiesQuery.data?.page ?? 1}
                pages={companiesQuery.data?.pages ?? 1}
                total={companiesQuery.data?.total ?? 0}
                onPageChange={handlePageChange}
              />
            </>
          )}
        </Card>
      )}

      {/* Create Company Dialog */}
      <Dialog
        open={createOpen}
        onOpenChange={(open) => {
          if (isSubmitting && !open) return;
          setCreateOpen(open);
          if (!open) reset();
        }}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle>New company</DialogTitle>
            <DialogDescription>
              Company names and website domains are normalized to prevent duplicates
            </DialogDescription>
          </DialogHeader>
          <form onSubmit={handleSubmit(onCreateSubmit)} className="space-y-4">
            <div className="space-y-1.5">
              <Label htmlFor="company-name">Name</Label>
              <Input id="company-name" placeholder="Stripe, Inc." {...register("name")} />
              {errors.name ? (
                <p className="text-xs text-destructive">{errors.name.message}</p>
              ) : null}
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="company-domain">Website domain (optional)</Label>
              <Input id="company-domain" placeholder="stripe.com" {...register("website_domain")} />
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="company-careers">Careers URL (optional)</Label>
              <Input
                id="company-careers"
                placeholder="https://stripe.com/jobs"
                {...register("careers_url")}
              />
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="company-logo">Logo URL (optional)</Label>
              <Input
                id="company-logo"
                placeholder="Auto-fetched from website domain if left blank"
                {...register("logo_url")}
              />
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="company-notes">Notes (optional)</Label>
              <Textarea
                id="company-notes"
                placeholder="Target team, referrals, or tech stack notes"
                {...register("notes")}
              />
            </div>

            <DialogFooter>
              <Button
                type="button"
                variant="outline"
                onClick={() => setCreateOpen(false)}
                disabled={isSubmitting}
              >
                Cancel
              </Button>
              <Button type="submit" variant="brand" disabled={isSubmitting}>
                {isSubmitting ? "Creating…" : "Create company"}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      <ConfirmDialog
        open={Boolean(deleteTarget)}
        onOpenChange={(open) => {
          if (!open) setDeleteTarget(null);
        }}
        title={`Delete ${deleteTarget?.name ?? "company"}?`}
        description="This removes the company and its aliases. Any linked job sources will remain active but become unlinked."
        confirmLabel="Delete company"
        destructive
        isPending={deleteCompany.isPending}
        onConfirm={() => void handleConfirmDelete()}
      />
    </div>
  );
}
