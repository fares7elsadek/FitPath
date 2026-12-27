import { Eye, Loader2, RefreshCw, Save } from "lucide-react";
import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { toast } from "sonner";

import {
  useAIStatusQuery,
  useFilterOptionsQuery,
  useFilterProfileQuery,
  usePreviewFilterProfileMutation,
  useTriggerAIEvaluateMutation,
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
        "min-h-10 sm:min-h-0 rounded-xl border px-3 py-1.5 text-xs font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring cursor-pointer",
        selected
          ? "border-primary bg-primary text-primary-foreground shadow-2xs"
          : "border-border/85 bg-card text-muted-foreground hover:border-primary/35 hover:bg-surface-subtle hover:text-foreground",
      )}
    >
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

export function FilterSettingsPage() {
  const profileQuery = useFilterProfileQuery();
  const optionsQuery = useFilterOptionsQuery();
  const aiStatusQuery = useAIStatusQuery();
  const updateProfile = useUpdateFilterProfileMutation();
  const previewMutation = usePreviewFilterProfileMutation();
  const reevaluateMutation = useTriggerReevaluateMutation();
  const triggerAIMutation = useTriggerAIEvaluateMutation();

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

  function updateDraft(next: FilterProfilePayload) {
    setDraft(next);
    if (preview) setPreviewStale(true);
  }

  function buildPayload(): FilterProfilePayload {
    const base = draft!;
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

  async function handlePreview() {
    if (!draft) return;
    try {
      const res = await previewMutation.mutateAsync(buildPayload());
      setPreview(res);
      setPreviewStale(false);
    } catch (err) {
      toast.error(toUiError(err).message);
    }
  }

  async function handleSave() {
    if (!draft) return;
    try {
      const saved = await updateProfile.mutateAsync(buildPayload());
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
    try {
      const res = await reevaluateMutation.mutateAsync();
      toast.success(res.message);
    } catch (err) {
      toast.error(toUiError(err).message);
    }
  }

  async function handleRunFitpathyNow() {
    try {
      const res = await triggerAIMutation.mutateAsync();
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
        description="Calibrate your deterministic screening rules and Fitpathy AI candidate context."
        actions={
          <>
            <Button
              variant="outline"
              size="sm"
              disabled={reevaluateMutation.isPending}
              onClick={() => void handleReevaluateNow()}
            >
              <RefreshCw
                className={`h-4 w-4 ${reevaluateMutation.isPending ? "animate-spin" : ""}`}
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
                <Eye className="h-4 w-4" />
              )}
              {previewMutation.isPending ? "Previewing…" : "Preview impact"}
            </Button>
            <Button size="sm" disabled={updateProfile.isPending} onClick={() => void handleSave()}>
              {updateProfile.isPending ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                <Save className="h-4 w-4" />
              )}
              {updateProfile.isPending ? "Saving…" : "Save & re-evaluate"}
            </Button>
          </>
        }
      />

      <div className="grid gap-6 lg:grid-cols-3">
        {/* Dry-Run Preview Panel */}
        <div className="space-y-4 lg:order-last">
          <Card className="lg:sticky lg:top-20 border-agent-border/75">
            <CardHeader>
              <div className="flex items-center justify-between gap-2">
                <CardTitle className="flex items-center gap-2">
                  <FitpathyAvatar size="sm" state={previewMutation.isPending ? "thinking" : "active"} />
                  Live Dry-Run Preview
                </CardTitle>
                {previewStale ? <Badge variant="warning">Draft changed</Badge> : null}
              </div>
              <CardDescription>
                Simulate your draft settings against open jobs without saving.
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-4">
              <Button
                className="w-full"
                variant="agent"
                disabled={previewMutation.isPending}
                onClick={() => void handlePreview()}
              >
                {previewMutation.isPending ? (
                  <Loader2 className="h-4 w-4 animate-spin" />
                ) : (
                  <Eye className="h-4 w-4" />
                )}
                {previewMutation.isPending ? "Running preview…" : "Run preview"}
              </Button>

              {preview ? (
                <div className="space-y-4">
                  <p className="text-xs text-muted-foreground">
                    Evaluated{" "}
                    <span className="font-mono font-semibold tabular-nums text-foreground">
                      {preview.evaluated_count}
                    </span>{" "}
                    open jobs:
                  </p>
                  <div className="grid grid-cols-3 gap-2 text-center">
                    <div className="rounded-xl border border-border/80 bg-surface-subtle/50 p-2.5">
                      <p className="font-display text-lg font-extrabold tabular-nums text-status-success">
                        {preview.counts.relevant ?? 0}
                      </p>
                      <p className="text-[11px] text-muted-foreground">Relevant</p>
                    </div>
                    <div className="rounded-xl border border-border/80 bg-surface-subtle/50 p-2.5">
                      <p className="font-display text-lg font-extrabold tabular-nums text-status-warning">
                        {preview.counts.needs_review ?? 0}
                      </p>
                      <p className="text-[11px] text-muted-foreground">Review</p>
                    </div>
                    <div className="rounded-xl border border-border/80 bg-surface-subtle/50 p-2.5">
                      <p className="font-display text-lg font-extrabold tabular-nums text-status-danger">
                        {preview.counts.rejected ?? 0}
                      </p>
                      <p className="text-[11px] text-muted-foreground">Rejected</p>
                    </div>
                  </div>

                  {preview.top_rejection_rules.length > 0 ? (
                    <div className="space-y-1.5">
                      <p className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                        Top rejection reasons
                      </p>
                      <ul className="space-y-1.5 text-xs">
                        {preview.top_rejection_rules.map((r) => (
                          <li key={r.rule} className="flex items-center justify-between gap-2">
                            <span className="capitalize">{r.rule.replace(/_/g, " ")}</span>
                            <Badge variant="muted" className="font-mono tabular-nums">
                              {r.count}
                            </Badge>
                          </li>
                        ))}
                      </ul>
                    </div>
                  ) : null}

                  {(preview.samples.relevant?.length ?? 0) > 0 ? (
                    <div className="space-y-1.5">
                      <p className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                        Sample Relevant
                      </p>
                      <ul className="space-y-1 text-xs">
                        {preview.samples.relevant!.slice(0, 3).map((s) => (
                          <li key={s.id} className="truncate">
                            <Link
                              to={`/jobs/${s.id}`}
                              className="font-medium text-primary hover:underline"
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
                <p className="text-xs leading-relaxed text-muted-foreground">
                  Tap <strong className="text-foreground">Run preview</strong> after tweaking any
                  setting to see how many open jobs pass, need review, or get rejected.
                </p>
              )}

              {profileQuery.data ? (
                <p className="border-t border-border/80 pt-3 font-mono text-[11px] tabular-nums text-muted-foreground">
                  Saved profile version: v{profileQuery.data.version}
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
              <CardTitle>Location, Relocation &amp; Visa Rules</CardTitle>
              <CardDescription>
                Jobs in your home country skip visa checks. Onsite/hybrid jobs in target relocation
                regions look for visa sponsorship or relocation signals.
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
                  <Label htmlFor="unknown-visa">When no visa/relocation text is found</Label>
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

              <div className="flex items-center justify-between gap-4 rounded-xl border border-border/80 bg-surface-subtle/40 p-3.5">
                <div className="space-y-0.5">
                  <p className="text-sm font-medium">Reject country-locked remote roles</p>
                  <p className="text-xs leading-relaxed text-muted-foreground">
                    Rejects postings like “Remote – US only” or “Remote – Germany” if your home
                    country is not covered (global &amp; regional remote covering your country still
                    pass).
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
              <CardTitle>Role Families, Seniority &amp; Experience</CardTitle>
              <CardDescription>
                Skip non-engineering roles (Accountant, Sales, etc.), overly senior levels, and
                postings asking for more years of experience than your ceiling.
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
                          target_role_families: toggleItem(
                            draft.target_role_families ?? [],
                            rf.id,
                          ),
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
              <p className="rounded-xl bg-surface-subtle/60 px-3.5 py-2 text-xs text-muted-foreground">
                Current ceiling: accepts roles asking for up to{" "}
                <span className="font-mono font-semibold tabular-nums text-foreground">
                  {maxYearsAccepted}+ years
                </span>
                ; rejects {maxYearsAccepted + 1}+ years.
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
                    placeholder="e.g. distributed, api, payments"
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
                    placeholder="e.g. embedded, firmware, sales"
                  />
                </div>
              </div>
            </CardContent>
          </Card>

          {/* Tech Stack & Spoken Languages */}
          <Card>
            <CardHeader>
              <CardTitle>Programming Languages, Frameworks &amp; Spoken Languages</CardTitle>
              <CardDescription>
                Jobs requiring only programming languages you don&apos;t list (e.g. Ruby on Rails)
                or requiring fluent German/Dutch will be rejected.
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

          {/* Fitpathy AI Candidate Bio / Mini CV Context */}
          <Card className="border-agent-border/75">
            <CardHeader className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
              <div className="flex items-start gap-3">
                <FitpathyAvatar
                  size="md"
                  state={
                    aiStatusQuery.data?.enabled
                      ? triggerAIMutation.isPending
                        ? "thinking"
                        : "active"
                      : "offline"
                  }
                />
                <div className="space-y-1">
                  <CardTitle>Fitpathy AI — Candidate Background &amp; Mini CV</CardTitle>
                  <CardDescription>
                    Add extra context about your experience, projects, domain strengths, or
                    dealbreakers. Fitpathy combines this with your filter rules and your saved Base
                    CV YAML (from{" "}
                    <Link
                      to="/applications/settings"
                      className="font-medium text-primary hover:underline"
                    >
                      Application Settings
                    </Link>
                    ) to evaluate <code className="font-mono text-xs">needs_review</code> and{" "}
                    <code className="font-mono text-xs">relevant</code> jobs in quota-safe batches.
                  </CardDescription>
                </div>
              </div>
              {aiStatusQuery.data?.enabled ? (
                <Button
                  type="button"
                  variant="agent"
                  size="sm"
                  className="shrink-0"
                  disabled={
                    triggerAIMutation.isPending || aiStatusQuery.data.pending_jobs === 0
                  }
                  onClick={() => void handleRunFitpathyNow()}
                >
                  {triggerAIMutation.isPending ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  ) : (
                    <FitpathyAvatar size="xs" state="active" />
                  )}
                  {triggerAIMutation.isPending
                    ? "Running…"
                    : `Run ${aiStatusQuery.data.agent_name} (${aiStatusQuery.data.pending_jobs})`}
                </Button>
              ) : null}
            </CardHeader>
            <CardContent className="space-y-3">
              {aiStatusQuery.data ? (
                <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
                  <Badge variant={aiStatusQuery.data.enabled ? "fitpathy" : "muted"}>
                    {aiStatusQuery.data.enabled
                      ? `${aiStatusQuery.data.agent_name} active`
                      : `${aiStatusQuery.data.agent_name} not configured`}
                  </Badge>
                  {aiStatusQuery.data.model_id ? (
                    <span className="font-mono">{aiStatusQuery.data.model_id}</span>
                  ) : null}
                  <span>· Batch size: {aiStatusQuery.data.batch_size}</span>
                  <span className="font-mono tabular-nums">
                    · Quota used today: {aiStatusQuery.data.batches_used_today}/
                    {aiStatusQuery.data.daily_batch_limit} batches
                  </span>
                </div>
              ) : null}
              <div className="space-y-1.5">
                <Label htmlFor="candidate-summary">Mini CV / Career Summary for Fitpathy</Label>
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
                  placeholder={
                    "e.g. Junior-to-mid Backend Engineer (1.5 YoE) specializing in Python, FastAPI, PostgreSQL, Docker, and event-driven microservices. Built production ATS scraping and REST APIs. Open to EU/UK/GCC relocation or remote roles. Not interested in PHP/WordPress or pure frontend."
                  }
                  className="text-sm leading-relaxed"
                />
              </div>
            </CardContent>
          </Card>
        </div>
      </div>
    </div>
  );
}
