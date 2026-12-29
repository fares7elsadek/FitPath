import { zodResolver } from "@hookform/resolvers/zod";
import { ArrowUpRight, ExternalLink, Plus, Radar, Trash2, X } from "lucide-react";
import { useEffect, useRef, useState, type FormEvent } from "react";
import { useForm } from "react-hook-form";
import { Link, useNavigate, useParams } from "react-router-dom";
import { toast } from "sonner";
import { z } from "zod";

import {
  useAddCompanyAliasMutation,
  useCompanyQuery,
  useDeleteCompanyAliasMutation,
  useDeleteCompanyMutation,
  useUpdateCompanyMutation,
} from "@/api/queries/companies";
import { useSourcesQuery } from "@/api/queries/sources";
import { CompanyLogo } from "@/components/common/CompanyLogo";
import { ConfirmDialog } from "@/components/common/ConfirmDialog";
import { EmptyState } from "@/components/common/EmptyState";
import { PageHeader } from "@/components/common/PageHeader";
import { ProviderBadge, SourceHealthBadge } from "@/components/common/StatusBadges";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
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
import { formatCompactRelativeTime } from "@/lib/format";
import { useIsMobile } from "@/lib/use-media-query";

const editCompanySchema = z.object({
  name: z.string().trim().min(1, "Name is required.").max(200),
  website_domain: z.string().trim().max(255).optional(),
  careers_url: z.string().trim().optional(),
  logo_url: z.string().trim().max(2048).optional(),
  notes: z.string().optional(),
});

type EditCompanyForm = z.infer<typeof editCompanySchema>;

export function CompanyDetailPage() {
  const { companyId } = useParams<{ companyId: string }>();
  const navigate = useNavigate();
  const isMobile = useIsMobile();

  const companyQuery = useCompanyQuery(companyId);
  const sourcesQuery = useSourcesQuery(
    companyId ? { company_id: companyId, page: 1, size: 50 } : {},
    { enabled: Boolean(companyId) },
  );
  const updateCompany = useUpdateCompanyMutation(companyId ?? "");
  const deleteCompany = useDeleteCompanyMutation();
  const addAlias = useAddCompanyAliasMutation(companyId ?? "");
  const deleteAlias = useDeleteCompanyAliasMutation(companyId ?? "");

  const [aliasInput, setAliasInput] = useState("");
  const [aliasError, setAliasError] = useState<string | null>(null);
  const [removingAliasIds, setRemovingAliasIds] = useState<Set<string>>(() => new Set());
  const [confirmDelete, setConfirmDelete] = useState(false);

  const {
    register,
    handleSubmit,
    reset,
    formState: { errors, isDirty, isSubmitting },
  } = useForm<EditCompanyForm>({
    resolver: zodResolver(editCompanySchema),
  });

  const hydratedIdRef = useRef<string | null>(null);

  useEffect(() => {
    if (!companyQuery.data) return;
    if (hydratedIdRef.current !== companyQuery.data.id || !isDirty) {
      reset({
        name: companyQuery.data.name,
        website_domain: companyQuery.data.website_domain ?? "",
        careers_url: companyQuery.data.careers_url ?? "",
        logo_url: companyQuery.data.logo_url ?? "",
        notes: companyQuery.data.notes ?? "",
      });
      hydratedIdRef.current = companyQuery.data.id;
    }
  }, [companyQuery.data, isDirty, reset]);

  if (companyQuery.isLoading) {
    return (
      <div className="space-y-4">
        <Skeleton className="h-10 w-64" />
        <Skeleton className="h-64 w-full" />
      </div>
    );
  }

  if (companyQuery.isError || !companyQuery.data) {
    return (
      <EmptyState
        title="Company not found"
        description="This company may have been deleted."
        action={
          <Button asChild variant="outline" size="sm">
            <Link to="/companies">Back to companies</Link>
          </Button>
        }
      />
    );
  }

  const company = companyQuery.data;
  const linkedSources = sourcesQuery.data?.items ?? [];

  async function onSave(values: EditCompanyForm) {
    try {
      await updateCompany.mutateAsync({
        name: values.name,
        website_domain: values.website_domain || null,
        careers_url: values.careers_url || null,
        logo_url: values.logo_url || null,
        notes: values.notes || null,
      });
      toast.success("Company updated");
    } catch (err) {
      toast.error(toUiError(err).message);
    }
  }

  async function handleAddAlias(event: FormEvent) {
    event.preventDefault();
    if (addAlias.isPending) return;
    const trimmed = aliasInput.trim();
    if (!trimmed) return;
    setAliasError(null);
    try {
      await addAlias.mutateAsync(trimmed);
      setAliasInput("");
      toast.success(`Added alias "${trimmed}"`);
    } catch (err) {
      const ui = toUiError(err);
      setAliasError(ui.message);
    }
  }

  async function handleRemoveAlias(aliasId: string, label: string) {
    if (removingAliasIds.has(aliasId)) return;
    setRemovingAliasIds((prev) => new Set(prev).add(aliasId));
    try {
      await deleteAlias.mutateAsync(aliasId);
      toast.success(`Removed alias "${label}"`);
    } catch (err) {
      toast.error(toUiError(err).message);
    } finally {
      setRemovingAliasIds((prev) => {
        const next = new Set(prev);
        next.delete(aliasId);
        return next;
      });
    }
  }

  async function handleDeleteCompany() {
    if (deleteCompany.isPending) return;
    try {
      await deleteCompany.mutateAsync(company.id);
      toast.success(`Deleted ${company.name}`);
      navigate("/companies", { replace: true });
    } catch (err) {
      toast.error(toUiError(err).message);
    }
  }

  return (
    <div className="space-y-6">
      <PageHeader
        backTo="/companies"
        backLabel="Companies"
        leading={<CompanyLogo name={company.name} logoUrl={company.logo_url} size="lg" />}
        title={company.name}
        description={`Normalized identity: ${company.normalized_name}`}
        actions={
          <>
            {company.careers_url ? (
              <Button asChild variant="outline" size="sm">
                <a href={company.careers_url} target="_blank" rel="noreferrer">
                  Careers page
                  <ExternalLink className="h-3.5 w-3.5" strokeWidth={1.5} />
                </a>
              </Button>
            ) : null}
            <Button asChild variant="brand" size="sm">
              <Link to={`/sources/new?companyId=${company.id}`}>
                <Plus className="h-4 w-4" strokeWidth={1.5} />
                Add source
              </Link>
            </Button>
            <Button variant="destructive" size="sm" onClick={() => setConfirmDelete(true)}>
              <Trash2 className="h-4 w-4" strokeWidth={1.5} />
              Delete
            </Button>
          </>
        }
      />

      <div className="grid gap-6 lg:grid-cols-3">
        <Card className="lg:col-span-2">
          <CardHeader>
            <CardTitle>Company details</CardTitle>
            <CardDescription>Edit name, canonical domain, careers URL, and notes</CardDescription>
          </CardHeader>
          <CardContent>
            <form onSubmit={handleSubmit(onSave)} className="space-y-4">
              <div className="grid gap-4 sm:grid-cols-2">
                <div className="space-y-1.5">
                  <Label htmlFor="edit-name">Name</Label>
                  <Input id="edit-name" {...register("name")} />
                  {errors.name ? (
                    <p className="text-xs text-destructive">{errors.name.message}</p>
                  ) : null}
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="edit-domain">Website domain</Label>
                  <Input
                    id="edit-domain"
                    placeholder="example.com"
                    {...register("website_domain")}
                  />
                </div>
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="edit-careers">Careers URL</Label>
                <Input id="edit-careers" placeholder="https://..." {...register("careers_url")} />
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="edit-logo">Logo URL</Label>
                <Input
                  id="edit-logo"
                  placeholder="Leave blank to show initials"
                  {...register("logo_url")}
                />
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="edit-notes">Notes</Label>
                <Textarea id="edit-notes" {...register("notes")} />
              </div>

              <div className="flex justify-end">
                <Button type="submit" variant="brand" disabled={!isDirty || isSubmitting}>
                  {isSubmitting ? "Saving…" : "Save changes"}
                </Button>
              </div>
            </form>
          </CardContent>
        </Card>

        <Card className="h-fit">
          <CardHeader>
            <CardTitle>Aliases</CardTitle>
            <CardDescription>
              Alternate names (e.g. &ldquo;Facebook&rdquo; → Meta) used when resolving company
              identity
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            <form onSubmit={handleAddAlias} className="flex gap-2">
              <Input
                value={aliasInput}
                onChange={(e) => {
                  setAliasInput(e.target.value);
                  if (aliasError) setAliasError(null);
                }}
                placeholder="Add alias"
                aria-label="New alias"
              />
              <Button type="submit" size="sm" disabled={addAlias.isPending || !aliasInput.trim()}>
                Add
              </Button>
            </form>
            {aliasError ? <p className="text-xs text-destructive">{aliasError}</p> : null}

            {company.aliases && company.aliases.length > 0 ? (
              <div className="flex flex-wrap gap-2">
                {company.aliases.map((alias) => (
                  <Badge key={alias.id} variant="secondary" className="py-1 pl-2.5 pr-1">
                    <span>{alias.alias}</span>
                    <button
                      type="button"
                      aria-label={`Remove alias ${alias.alias}`}
                      disabled={removingAliasIds.has(alias.id)}
                      onClick={() => void handleRemoveAlias(alias.id, alias.alias)}
                      className="ml-1 flex h-5 w-5 items-center justify-center rounded-sm text-muted-foreground transition-colors duration-150 hover:bg-background hover:text-foreground disabled:opacity-50 cursor-pointer"
                    >
                      <X className="h-3 w-3" strokeWidth={1.5} />
                    </button>
                  </Badge>
                ))}
              </div>
            ) : (
              <p className="text-sm text-muted-foreground">No aliases added yet</p>
            )}
          </CardContent>
        </Card>
      </div>

      <Card className="overflow-hidden">
        <CardHeader className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <CardTitle>Linked job sources</CardTitle>
            <CardDescription>ATS boards and career feeds linked to {company.name}</CardDescription>
          </div>
          <Button asChild size="sm" variant="outline" className="self-start sm:self-auto">
            <Link to={`/sources/new?companyId=${company.id}`}>
              <Plus className="h-4 w-4" strokeWidth={1.5} />
              Add source
            </Link>
          </Button>
        </CardHeader>
        {linkedSources.length === 0 ? (
          <CardContent>
            <EmptyState
              icon={<Radar className="h-4 w-4" strokeWidth={1.5} />}
              title="No sources linked yet"
              description={`Add an ATS job board (Greenhouse, Lever, Ashby, Workable, Recruitee, Teamtailor, SmartRecruiters, or Personio) for ${company.name}.`}
              action={
                <Button asChild size="sm">
                  <Link to={`/sources/new?companyId=${company.id}`}>Add source</Link>
                </Button>
              }
            />
          </CardContent>
        ) : isMobile ? (
          <div className="divide-y divide-border">
            {linkedSources.map((s) => (
              <div key={s.id} className="space-y-2.5 p-4">
                <div className="flex items-start justify-between gap-2">
                  <Link
                    to={`/sources/${s.id}`}
                    className="text-sm font-medium text-foreground hover:text-brand hover:underline"
                  >
                    {s.display_name}
                  </Link>
                  <span className="font-mono text-xs tabular-nums text-muted-foreground">
                    {s.last_posting_count ?? "—"} postings
                  </span>
                </div>
                <div className="flex flex-wrap items-center gap-1.5">
                  <ProviderBadge kind={s.provider_kind} />
                  <SourceHealthBadge source={s} />
                </div>
                <div className="flex items-center justify-between gap-2 pt-1">
                  <span className="font-mono text-xs tabular-nums text-muted-foreground">
                    Last success: {formatCompactRelativeTime(s.last_success_at)}
                  </span>
                  <Button asChild variant="outline" size="sm">
                    <Link to={`/sources/${s.id}`} aria-label={`View ${s.display_name}`}>
                      View
                      <ArrowUpRight className="h-3.5 w-3.5" strokeWidth={1.5} />
                    </Link>
                  </Button>
                </div>
              </div>
            ))}
          </div>
        ) : (
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Source</TableHead>
                <TableHead>Provider</TableHead>
                <TableHead>Status</TableHead>
                <TableHead>Last success</TableHead>
                <TableHead className="text-right">Postings</TableHead>
                <TableHead className="text-right">Actions</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {linkedSources.map((s) => (
                <TableRow
                  key={s.id}
                  className="cursor-pointer"
                  onClick={(event) => {
                    const target = event.target as HTMLElement | null;
                    if (target?.closest("a, button")) return;
                    navigate(`/sources/${s.id}`);
                  }}
                >
                  <TableCell>
                    <Link
                      to={`/sources/${s.id}`}
                      className="font-medium text-foreground hover:text-brand hover:underline"
                    >
                      {s.display_name}
                    </Link>
                  </TableCell>
                  <TableCell>
                    <ProviderBadge kind={s.provider_kind} />
                  </TableCell>
                  <TableCell>
                    <SourceHealthBadge source={s} />
                  </TableCell>
                  <TableCell className="font-mono text-xs tabular-nums text-muted-foreground">
                    {formatCompactRelativeTime(s.last_success_at)}
                  </TableCell>
                  <TableCell className="text-right font-mono font-medium tabular-nums">
                    {s.last_posting_count ?? "—"}
                  </TableCell>
                  <TableCell className="text-right">
                    <Button asChild variant="outline" size="sm">
                      <Link to={`/sources/${s.id}`} aria-label={`View ${s.display_name}`}>
                        View
                        <ArrowUpRight className="h-3.5 w-3.5" strokeWidth={1.5} />
                      </Link>
                    </Button>
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        )}
      </Card>

      <ConfirmDialog
        open={confirmDelete}
        onOpenChange={setConfirmDelete}
        title={`Delete ${company.name}?`}
        description="This removes the company and its aliases. Any linked job sources will keep running but will be unlinked from this company."
        confirmLabel="Delete company"
        destructive
        isPending={deleteCompany.isPending}
        onConfirm={() => void handleDeleteCompany()}
      />
    </div>
  );
}
