import { Check, Eye, Loader2, RefreshCw, Save } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { toast } from "sonner";

import {
  useFilterOptionsQuery,
  useFilterProfileQuery,
  usePreviewFilterProfileMutation,
  useTriggerReevaluateMutation,
  useUpdateFilterProfileMutation,
} from "@/api/queries/filters";
import type {
  FilterPreview,
  FilterProfile,
  FilterProfilePayload,
  UnknownVisaPolicy,
} from "@/api/types";
import { FitpathyAvatar } from "@/components/brand/FitpathyAvatar";
import {
  FitpathyRunButton,
  FitpathyStatusBadge,
} from "@/components/brand/FitpathyRunPanel";
import { ErrorState } from "@/components/common/ErrorState";
import { PageHeader } from "@/components/common/PageHeader";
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
import { Select } from "@/components/ui/select";
import { Skeleton } from "@/components/ui/skeleton";
import { Switch } from "@/components/ui/switch";
import { Textarea } from "@/components/ui/textarea";
import { AIModelsSection } from "@/features/filters/AIModelsSection";
import { useFitpathyRunner } from "@/features/filters/useFitpathyRunner";
import { toUiError } from "@/lib/errors";
import { cn } from "@/lib/utils";

function ChipToggle({
  label,
  selected,
  onClick,
}: {
  label: string;
  selected: boolean;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      aria-pressed={selected}
      onClick={onClick}
      className={cn(
        "inline-flex min-h-10 sm:min-h-0 items-center gap-1.5 rounded-[8px] border px-3 py-1.5 text-xs font-medium transition-[color,background-color,border-color] duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring cursor-pointer",
        selected
          ? "border-brand-border bg-brand-subtle text-foreground"
          : "border-border bg-card text-muted-foreground hover:border-input hover:bg-surface-subtle hover:text-foreground",
      )}
    >
      {selected ? (
        <Check className="h-3 w-3 shrink-0 text-brand" strokeWidth={2.2} />
      ) : (
        <span aria-hidden="true" className="h-1.5 w-1.5 shrink-0 rounded-full bg-input" />
      )}
      {label}
    </button>
  );
}

function toggleItem(list: string[], value: string): string[] {
  return list.includes(value) ? list.filter((x) => x !== value) : [...list, value];
}

function profileToDraft(p: FilterProfile): FilterProfilePayload {
  return {
    home_country_code: p.home_country_code ?? "EG",
    target_role_families: p.target_role_families ?? [],
    include_title_keywords: p.include_title_keywords ?? [],
    exclude_title_keywords: p.exclude_title_keywords ?? [],
    excluded_seniority: p.excluded_seniority ?? [],
    years_of_experience: p.years_of_experience ?? 1,
    experience_tolerance_years: p.experience_tolerance_years ?? 1,
    known_skills: p.known_skills ?? [],
    known_languages: p.known_languages ?? [],
    accepted_work_modes: p.accepted_work_modes ?? [],
    relocation_regions: p.relocation_regions ?? [],
    excluded_employment_types: p.excluded_employment_types ?? [],
    unknown_visa_policy: p.unknown_visa_policy ?? "needs_review",
    respect_remote_scope: p.respect_remote_scope ?? true,
    candidate_summary: p.candidate_summary ?? "",
  };
}

function normalizePayload(
  base: FilterProfilePayload,
  includeKwText: string,
  excludeKwText: string,
): FilterProfilePayload {
  return {
    ...base,
    candidate_summary: base.candidate_summary?.trim() ? base.candidate_summary.trim() : null,
    include_title_keywords: includeKwText
      .split(",")
      .map((s) => s.trim())
      .filter(Boolean),
    exclude_title_keywords: excludeKwText
      .split(",")
      .map((s) => s.trim())
      .filter(Boolean),
  };
}

export function FilterSettingsPage() {
  const profileQuery = useFilterProfileQuery();
  const optionsQuery = useFilterOptionsQuery();
  const fitpathy = useFitpathyRunner();
  const updateProfile = useUpdateFilterProfileMutation();
  const previewMutation = usePreviewFilterProfileMutation();
  const reevaluateMutation = useTriggerReevaluateMutation();

  const [draft, setDraft] = useState<FilterProfilePayload | null>(null);
  const [includeKwText, setIncludeKwText] = useState("");
  const [excludeKwText, setExcludeKwText] = useState("");
  const [preview, setPreview] = useState<FilterPreview | null>(null);
  const [previewStale, setPreviewStale] = useState(false);

  useEffect(() => {
    if (profileQuery.data && draft === null) {
      const p = profileQuery.data;
      setDraft(profileToDraft(p));
      setIncludeKwText((p.include_title_keywords ?? []).join(", "));
      setExcludeKwText((p.exclude_title_keywords ?? []).join(", "));
    }
  }, [profileQuery.data, draft]);

  const isDirty = useMemo(() => {
    if (!draft || !profileQuery.data) return false;
    const saved = profileToDraft(profileQuery.data);
    const savedNorm = normalizePayload(
      saved,
      (saved.include_title_keywords ?? []).join(", "),
      (saved.exclude_title_keywords ?? []).join(", "),
    );
    const currentNorm = normalizePayload(draft, includeKwText, excludeKwText);
    return JSON.stringify(savedNorm) !== JSON.stringify(currentNorm);
  }, [draft, includeKwText, excludeKwText, profileQuery.data]);

  function updateDraft(next: FilterProfilePayload) {
    setDraft(next);
    if (preview) setPreviewStale(true);
  }

  async function handlePreview() {
    if (!draft || previewMutation.isPending) return;
    try {
      const res = await previewMutation.mutateAsync(
        normalizePayload(draft, includeKwText, excludeKwText),
      );
      setPreview(res);
      setPreviewStale(false);
    } catch (err) {
      toast.error(toUiError(err).message);
    }
  }

  async function handleSave() {
    if (!draft || updateProfile.isPending) return;
    try {
      const saved = await updateProfile.mutateAsync(
        normalizePayload(draft, includeKwText, excludeKwText),
      );
      setDraft(profileToDraft(saved));
      setIncludeKwText((saved.include_title_keywords ?? []).join(", "));
      setExcludeKwText((saved.exclude_title_keywords ?? []).join(", "));
      toast.success(
        `Saved filter profile (v${saved.version}) and queued re-evaluation for open jobs`,
      );
    } catch (err) {
      toast.error(toUiError(err).message);
    }
  }

  async function handleReevaluateNow() {
    if (reevaluateMutation.isPending) return;
    try {
      const res = await reevaluateMutation.mutateAsync();
      toast.success(res.message);
    } catch (err) {
      toast.error(toUiError(err).message);
    }
  }

  if (profileQuery.isLoading || optionsQuery.isLoading) {
    return (
      <div className="space-y-4">
        <Skeleton className="h-10 w-64" />
        <Skeleton className="h-80 w-full" />
      </div>
    );
  }

  if (profileQuery.isError || optionsQuery.isError || !draft || !optionsQuery.data) {
    return (
      <ErrorState
        title="Could not load filter settings"
        description="Failed to retrieve your filter profile or available options."
        onRetry={() => {
          void profileQuery.refetch();
          void optionsQuery.refetch();
        }}
      />
    );
  }

  const options = optionsQuery.data;
  const maxYearsAccepted =
    (draft.years_of_experience ?? 0) + (draft.experience_tolerance_years ?? 0);

  return (
    <div className="space-y-6">
      <PageHeader
        title="Job Filter Settings"
        description="Calibrate deterministic screening rules and Fitpathy candidate context"
        badge={isDirty ? <Badge variant="warning">Unsaved changes</Badge> : undefined}
        actions={
          <>
            <Button
              variant="outline"
              size="sm"
              disabled={reevaluateMutation.isPending}
              onClick={() => void handleReevaluateNow()}
            >
              <RefreshCw
                strokeWidth={1.5}
                className={cn("h-4 w-4", reevaluateMutation.isPending && "animate-spin")}
              />
              Re-evaluate all
            </Button>
            <Button
              variant="outline"
              size="sm"
              disabled={previewMutation.isPending}
              onClick={() => void handlePreview()}
            >
              {previewMutation.isPending ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                <Eye className="h-4 w-4" strokeWidth={1.5} />
              )}
              {previewMutation.isPending ? "Previewing…" : "Preview impact"}
            </Button>
            <Button
              variant="brand"
              size="sm"
              disabled={updateProfile.isPending}
              onClick={() => void handleSave()}
            >
              {updateProfile.isPending ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                <Save className="h-4 w-4" strokeWidth={1.5} />
              )}
              {updateProfile.isPending ? "Saving…" : "Save & re-evaluate"}
            </Button>
          </>
        }
      />

      <div className="grid gap-6 lg:grid-cols-3">
        {/* Dry-Run Preview Panel */}
        <div className="space-y-4 lg:order-last">
          <Card className="lg:sticky lg:top-20">
            <CardHeader>
              <div className="flex items-center justify-between gap-2">
                <CardTitle className="flex items-center gap-2">
                  <FitpathyAvatar
                    size="sm"
                    state={previewMutation.isPending ? "thinking" : "active"}
                  />
                  Dry-run preview
                </CardTitle>
                {previewStale ? <Badge variant="warning">Draft changed</Badge> : null}
              </div>
              <CardDescription>
                Simulate your draft settings against open jobs without saving
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-4">
              <Button
                className="w-full"
                variant="outline"
                disabled={previewMutation.isPending}
                onClick={() => void handlePreview()}
              >
                {previewMutation.isPending ? (
                  <Loader2 className="h-4 w-4 animate-spin" />
                ) : (
                  <Eye className="h-4 w-4" strokeWidth={1.5} />
                )}
                {previewMutation.isPending ? "Running preview…" : "Run preview"}
              </Button>

              {preview ? (
                <div className="space-y-4">
                  <p className="text-xs text-muted-foreground">
                    Evaluated{" "}
                    <span className="font-mono font-medium tabular-nums text-foreground">
                      {preview.evaluated_count}
                    </span>{" "}
                    open jobs
                  </p>
                  <div className="grid grid-cols-3 gap-2 text-center">
                    <div className="rounded-lg border border-border bg-surface-subtle/50 p-2.5">
                      <p className="text-lg font-medium tabular-nums text-status-success">
                        {preview.counts.relevant ?? 0}
                      </p>
                      <p className="text-xs text-muted-foreground">Relevant</p>
                    </div>
                    <div className="rounded-lg border border-border bg-surface-subtle/50 p-2.5">
                      <p className="text-lg font-medium tabular-nums text-status-warning">
                        {preview.counts.needs_review ?? 0}
                      </p>
                      <p className="text-xs text-muted-foreground">Review</p>
                    </div>
                    <div className="rounded-lg border border-border bg-surface-subtle/50 p-2.5">
                      <p className="text-lg font-medium tabular-nums text-status-danger">
                        {preview.counts.rejected ?? 0}
                      </p>
                      <p className="text-xs text-muted-foreground">Rejected</p>
                    </div>
                  </div>

                  {preview.top_rejection_rules.length > 0 ? (
                    <div className="space-y-1.5">
                      <p className="text-xs font-medium text-muted-foreground">
                        Top rejection reasons
                      </p>
                      <ul className="space-y-1.5 text-xs">
                        {preview.top_rejection_rules.map((r) => (
                          <li key={r.rule} className="flex items-center justify-between gap-2">
                            <span className="capitalize text-foreground-secondary">
                              {r.rule.replace(/_/g, " ")}
                            </span>
                            <span className="font-mono tabular-nums text-muted-foreground">
                              {r.count}
                            </span>
                          </li>
                        ))}
                      </ul>
                    </div>
                  ) : null}

                  {(preview.samples.relevant?.length ?? 0) > 0 ? (
                    <div className="space-y-1.5">
                      <p className="text-xs font-medium text-muted-foreground">Sample relevant</p>
                      <ul className="space-y-1 text-xs">
                        {preview.samples.relevant!.slice(0, 3).map((s) => (
                          <li key={s.id} className="truncate">
                            <Link
                              to={`/jobs/${s.id}`}
                              className="font-medium text-brand hover:underline"
                            >
                              {s.title}
                            </Link>
                          </li>
                        ))}
                      </ul>
                    </div>
                  ) : null}
                </div>
              ) : (
                <p className="text-xs leading-5 text-muted-foreground">
                  Run a preview after editing rules to see how many open jobs pass, need review, or
                  get rejected.
                </p>
              )}

              {profileQuery.data ? (
                <p className="border-t border-border pt-3 font-mono text-xs tabular-nums text-muted-foreground">
                  Saved profile: v{profileQuery.data.version}
                </p>
              ) : null}
            </CardContent>
          </Card>
        </div>

        {/* Questionnaire Sections */}
        <div className="space-y-6 lg:col-span-2 min-w-0">
          {/* Location, Relocation & Remote Scope */}
          <Card>
            <CardHeader>
              <CardTitle>Location, relocation &amp; visa rules</CardTitle>
              <CardDescription>
                Jobs in your home country skip visa checks. Onsite and hybrid jobs abroad check for
                visa sponsorship or relocation support.
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-5">
              <div className="grid gap-4 sm:grid-cols-2">
                <div className="space-y-1.5">
                  <Label htmlFor="home-country">Home country</Label>
                  <Select
                    id="home-country"
                    value={draft.home_country_code}
                    onChange={(e) => updateDraft({ ...draft, home_country_code: e.target.value })}
                    wrapperClassName="w-full"
                  >
                    {options.countries.map((c) => (
                      <option key={c.code} value={c.code}>
                        {c.name} ({c.code})
                      </option>
                    ))}
                  </Select>
                </div>

                <div className="space-y-1.5">
                  <Label htmlFor="unknown-visa">When no visa or relocation text is found</Label>
                  <Select
                    id="unknown-visa"
                    value={draft.unknown_visa_policy}
                    onChange={(e) =>
                      updateDraft({
                        ...draft,
                        unknown_visa_policy: e.target.value as UnknownVisaPolicy,
                      })
                    }
                    wrapperClassName="w-full"
                  >
                    {options.unknown_visa_policies.map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.label}
                      </option>
                    ))}
                  </Select>
                </div>
              </div>

              <div className="space-y-2">
                <Label>Target relocation regions (for onsite/hybrid abroad)</Label>
                <div className="flex flex-wrap gap-2">
                  {options.relocation_regions.map((r) => (
                    <ChipToggle
                      key={r.code}
                      label={r.label}
                      selected={(draft.relocation_regions ?? []).includes(r.code)}
                      onClick={() =>
                        updateDraft({
                          ...draft,
                          relocation_regions: toggleItem(draft.relocation_regions ?? [], r.code),
                        })
                      }
                    />
                  ))}
                </div>
              </div>

              <div className="space-y-2">
                <Label>Accepted work modes</Label>
                <div className="flex flex-wrap gap-2">
                  {options.work_modes.map((m) => (
                    <ChipToggle
                      key={m.id}
                      label={m.label}
                      selected={(draft.accepted_work_modes ?? []).includes(m.id)}
                      onClick={() =>
                        updateDraft({
                          ...draft,
                          accepted_work_modes: toggleItem(draft.accepted_work_modes ?? [], m.id),
                        })
                      }
                    />
                  ))}
                </div>
              </div>

              <div className="flex items-center justify-between gap-4 rounded-lg border border-border bg-surface-subtle/40 p-3.5">
                <div className="space-y-0.5">
                  <p className="text-sm font-medium text-foreground">
                    Reject country-locked remote roles
                  </p>
                  <p className="text-xs leading-5 text-muted-foreground">
                    Rejects postings like “Remote – US only” if your home country is not covered.
                  </p>
                </div>
                <Switch
                  aria-label="Reject country-locked remote roles"
                  checked={Boolean(draft.respect_remote_scope)}
                  onCheckedChange={(checked) =>
                    updateDraft({ ...draft, respect_remote_scope: checked })
                  }
                />
              </div>
            </CardContent>
          </Card>

          {/* Role & Seniority */}
          <Card>
            <CardHeader>
              <CardTitle>Role families, seniority &amp; experience</CardTitle>
              <CardDescription>
                Exclude non-engineering roles, mismatched seniority levels, and experience floors
                above your ceiling
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-5">
              <div className="space-y-2">
                <Label>Target role families</Label>
                <div className="flex flex-wrap gap-2">
                  {options.role_families.map((rf) => (
                    <ChipToggle
                      key={rf.id}
                      label={rf.label}
                      selected={(draft.target_role_families ?? []).includes(rf.id)}
                      onClick={() =>
                        updateDraft({
                          ...draft,
                          target_role_families: toggleItem(draft.target_role_families ?? [], rf.id),
                        })
                      }
                    />
                  ))}
                </div>
              </div>

              <div className="grid gap-4 sm:grid-cols-2">
                <div className="space-y-1.5">
                  <Label htmlFor="years-exp">Your years of experience</Label>
                  <Input
                    id="years-exp"
                    type="number"
                    min={0}
                    max={50}
                    value={draft.years_of_experience ?? 1}
                    onChange={(e) =>
                      updateDraft({
                        ...draft,
                        years_of_experience: Math.max(0, Number(e.target.value) || 0),
                      })
                    }
                  />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="exp-tol">Experience tolerance (+years)</Label>
                  <Input
                    id="exp-tol"
                    type="number"
                    min={0}
                    max={10}
                    value={draft.experience_tolerance_years ?? 1}
                    onChange={(e) =>
                      updateDraft({
                        ...draft,
                        experience_tolerance_years: Math.max(0, Number(e.target.value) || 0),
                      })
                    }
                  />
                </div>
              </div>
              <p className="rounded-lg border border-border bg-surface-subtle/50 px-3.5 py-2 text-xs text-muted-foreground">
                Current ceiling: accepts roles asking for up to{" "}
                <span className="font-mono font-medium tabular-nums text-foreground">
                  {maxYearsAccepted}+ years
                </span>
                ; rejects {maxYearsAccepted + 1}+ years
              </p>

              <div className="space-y-2">
                <Label>Excluded seniority levels</Label>
                <div className="flex flex-wrap gap-2">
                  {options.seniority_levels.map((s) => (
                    <ChipToggle
                      key={s.id}
                      label={s.label}
                      selected={(draft.excluded_seniority ?? []).includes(s.id)}
                      onClick={() =>
                        updateDraft({
                          ...draft,
                          excluded_seniority: toggleItem(draft.excluded_seniority ?? [], s.id),
                        })
                      }
                    />
                  ))}
                </div>
              </div>

              <div className="space-y-2">
                <Label>Excluded employment types</Label>
                <div className="flex flex-wrap gap-2">
                  {options.employment_types.map((et) => (
                    <ChipToggle
                      key={et.id}
                      label={et.label}
                      selected={(draft.excluded_employment_types ?? []).includes(et.id)}
                      onClick={() =>
                        updateDraft({
                          ...draft,
                          excluded_employment_types: toggleItem(
                            draft.excluded_employment_types ?? [],
                            et.id,
                          ),
                        })
                      }
                    />
                  ))}
                </div>
              </div>

              <div className="grid gap-4 sm:grid-cols-2">
                <div className="space-y-1.5">
                  <Label htmlFor="include-kw">Extra include title keywords</Label>
                  <Input
                    id="include-kw"
                    value={includeKwText}
                    onChange={(e) => {
                      setIncludeKwText(e.target.value);
                      if (preview) setPreviewStale(true);
                    }}
                    placeholder="distributed, api, payments"
                  />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="exclude-kw">Extra exclude title keywords</Label>
                  <Input
                    id="exclude-kw"
                    value={excludeKwText}
                    onChange={(e) => {
                      setExcludeKwText(e.target.value);
                      if (preview) setPreviewStale(true);
                    }}
                    placeholder="embedded, firmware, sales"
                  />
                </div>
              </div>
            </CardContent>
          </Card>

          {/* Tech Stack & Spoken Languages */}
          <Card>
            <CardHeader>
              <CardTitle>Programming languages, frameworks &amp; spoken languages</CardTitle>
              <CardDescription>
                Jobs requiring only unlisted languages or spoken languages you do not speak are
                rejected
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-5">
              <div className="space-y-2">
                <Label>Programming languages</Label>
                <div className="flex flex-wrap gap-2">
                  {options.skills
                    .filter((s) => s.category === "language")
                    .map((s) => (
                      <ChipToggle
                        key={s.id}
                        label={s.label}
                        selected={(draft.known_skills ?? []).includes(s.id)}
                        onClick={() =>
                          updateDraft({
                            ...draft,
                            known_skills: toggleItem(draft.known_skills ?? [], s.id),
                          })
                        }
                      />
                    ))}
                </div>
              </div>

              <div className="space-y-2">
                <Label>Frameworks</Label>
                <div className="flex flex-wrap gap-2">
                  {options.skills
                    .filter((s) => s.category === "framework")
                    .map((s) => (
                      <ChipToggle
                        key={s.id}
                        label={s.label}
                        selected={(draft.known_skills ?? []).includes(s.id)}
                        onClick={() =>
                          updateDraft({
                            ...draft,
                            known_skills: toggleItem(draft.known_skills ?? [], s.id),
                          })
                        }
                      />
                    ))}
                </div>
              </div>

              <div className="space-y-2">
                <Label>Spoken languages you know</Label>
                <div className="flex flex-wrap gap-2">
                  {options.spoken_languages.map((lang) => (
                    <ChipToggle
                      key={lang.id}
                      label={lang.label}
                      selected={(draft.known_languages ?? []).includes(lang.id)}
                      onClick={() =>
                        updateDraft({
                          ...draft,
                          known_languages: toggleItem(draft.known_languages ?? [], lang.id),
                        })
                      }
                    />
                  ))}
                </div>
              </div>
            </CardContent>
          </Card>

          {/* AI Models & Quota Pool */}
          <AIModelsSection />

          {/* Fitpathy Candidate Context */}
          <Card className="border-agent-border border-l-[3px] border-l-agent">
            <CardHeader className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
              <div className="flex items-start gap-3">
                <FitpathyAvatar
                  size="md"
                  state={
                    fitpathy.aiStatus?.enabled
                      ? fitpathy.isRunning
                        ? "thinking"
                        : "active"
                      : "offline"
                  }
                />
                <div className="space-y-1">
                  <CardTitle>Fitpathy — candidate background &amp; mini CV</CardTitle>
                  <CardDescription>
                    Combined with your filter rules and Base CV YAML (from{" "}
                    <Link
                      to="/applications/settings"
                      className="font-medium text-brand hover:underline"
                    >
                      Application Settings
                    </Link>
                    ) when scoring <code className="font-mono text-xs">needs_review</code> and{" "}
                    <code className="font-mono text-xs">relevant</code> jobs.
                  </CardDescription>
                </div>
              </div>
              <FitpathyRunButton runner={fitpathy} className="shrink-0" />
            </CardHeader>
            <CardContent className="space-y-3">
              {fitpathy.aiStatus ? (
                <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
                  <FitpathyStatusBadge runner={fitpathy} />
                  {fitpathy.aiStatus.model_id ? (
                    <span className="font-mono">{fitpathy.aiStatus.model_id}</span>
                  ) : null}
                  <span>· Batch size: {fitpathy.aiStatus.batch_size}</span>
                  <span className="font-mono tabular-nums">
                    · Quota: {fitpathy.aiStatus.batches_used_today}/
                    {fitpathy.aiStatus.daily_batch_limit} batches
                  </span>
                </div>
              ) : null}
              <div className="space-y-1.5">
                <Label htmlFor="candidate-summary">Mini CV / career summary for Fitpathy</Label>
                <Textarea
                  id="candidate-summary"
                  rows={6}
                  value={draft.candidate_summary ?? ""}
                  onChange={(e) =>
                    updateDraft({
                      ...draft,
                      candidate_summary: e.target.value,
                    })
                  }
                  placeholder="Backend Engineer (1.5 YoE) working with Python, FastAPI, PostgreSQL, and Docker. Open to EU/UK relocation or remote roles."
                  className="text-sm leading-6"
                />
              </div>
            </CardContent>
          </Card>
        </div>
      </div>
    </div>
  );
}
