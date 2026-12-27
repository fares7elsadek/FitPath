import {
  AlertCircle,
  AlertTriangle,
  CheckCircle2,
  ExternalLink,
  GitBranch,
  HelpCircle,
  Loader2,
  MapPin,
  MinusCircle,
  RotateCcw,
  Send,
  ThumbsDown,
  ThumbsUp,
  XCircle,
} from "lucide-react";
import { useEffect, useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { toast } from "sonner";

import { useStartApplicationFromJobMutation } from "@/api/queries/applications";
import {
  useDeleteJobOverrideMutation,
  useJobDetailQuery,
  useSetJobOverrideMutation,
  useUnmergePostingMutation,
} from "@/api/queries/jobs";
import type { FilterDecision, ProviderKind, RuleResult } from "@/api/types";
import { FitpathyAvatar } from "@/components/brand/FitpathyAvatar";
import { CompanyLogo } from "@/components/common/CompanyLogo";
import { EmptyState } from "@/components/common/EmptyState";
import { PageHeader } from "@/components/common/PageHeader";
import { ProviderBadge } from "@/components/common/StatusBadges";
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
import { Skeleton } from "@/components/ui/skeleton";
import { DecisionBadge, MatchScorePill } from "@/features/jobs/JobsPage";
import { toUiError } from "@/lib/errors";
import { formatAbsoluteTime, formatRelativeTime } from "@/lib/format";
import { cn } from "@/lib/utils";

function RuleIcon({ outcome }: { outcome: string }) {
  if (outcome === "pass") return <CheckCircle2 className="h-4 w-4 shrink-0 text-status-success" />;
  if (outcome === "reject") return <XCircle className="h-4 w-4 shrink-0 text-status-danger" />;
  if (outcome === "unknown") return <HelpCircle className="h-4 w-4 shrink-0 text-status-warning" />;
  return <MinusCircle className="h-4 w-4 shrink-0 text-muted-foreground" />;
}

function RuleOutcomeBadge({ outcome }: { outcome: string }) {
  const variant =
    outcome === "pass"
      ? "success"
      : outcome === "reject"
        ? "danger"
        : outcome === "unknown"
          ? "warning"
          : "muted";
  return (
    <Badge variant={variant} className="uppercase text-[10px]">
      {outcome}
    </Badge>
  );
}

function ruleContainerTone(outcome: string): string {
  if (outcome === "reject") return "border-status-danger-border/70 bg-status-danger-bg/30";
  if (outcome === "unknown") return "border-status-warning-border/70 bg-status-warning-bg/30";
  if (outcome === "pass") return "border-border/80 bg-surface-subtle/40";
  return "border-border/70 bg-surface-subtle/25";
}

export function JobDetailPage() {
  const { jobId } = useParams<{ jobId: string }>();
  const navigate = useNavigate();

  const detailQuery = useJobDetailQuery(jobId);
  const startApplication = useStartApplicationFromJobMutation();
  const setOverride = useSetJobOverrideMutation();
  const deleteOverride = useDeleteJobOverrideMutation();
  const unmergePosting = useUnmergePostingMutation();

  const [overrideNote, setOverrideNote] = useState("");
  const [pendingDecision, setPendingDecision] = useState<FilterDecision | null>(null);
  const [unmergingPostingId, setUnmergingPostingId] = useState<string | null>(null);

  // Reset local form inputs when switching between jobs
  useEffect(() => {
    setOverrideNote("");
    setPendingDecision(null);
    setUnmergingPostingId(null);
  }, [jobId]);

  if (detailQuery.isLoading) {
    return (
      <div className="space-y-4">
        <Skeleton className="h-10 w-72" />
        <Skeleton className="h-64 w-full" />
      </div>
    );
  }

  if (detailQuery.isError || !detailQuery.data) {
    return (
      <EmptyState
        icon={<AlertCircle className="h-5 w-5" />}
        title="Job not found"
        description="This job may have been removed or the link is invalid."
        action={
          <Button asChild variant="outline" size="sm">
            <Link to="/jobs">Back to Jobs</Link>
          </Button>
        }
      />
    );
  }

  const job = detailQuery.data;

  async function handleOverride(decision: FilterDecision) {
    setPendingDecision(decision);
    try {
      await setOverride.mutateAsync({
        jobId: job.id,
        decision,
        note: overrideNote.trim() || null,
      });
      setOverrideNote("");
      toast.success(`Marked job as ${decision}`);
    } catch (err) {
      toast.error(toUiError(err).message);
    } finally {
      setPendingDecision(null);
    }
  }

  async function handleClearOverride() {
    try {
      await deleteOverride.mutateAsync(job.id);
      toast.success("Manual override cleared");
    } catch (err) {
      toast.error(toUiError(err).message);
    }
  }

  async function handleStartApply() {
    try {
      const res = await startApplication.mutateAsync(job.id);
      navigate(`/applications/${res.application_id}`);
    } catch (err) {
      toast.error(toUiError(err).message);
    }
  }

  async function handleUnmerge(postingId: string) {
    setUnmergingPostingId(postingId);
    try {
      const res = await unmergePosting.mutateAsync({ jobId: job.id, postingId });
      toast.success("Posting split into a separate canonical job");
      navigate(`/jobs/${res.new_job_id}`);
    } catch (err) {
      toast.error(toUiError(err).message);
    } finally {
      setUnmergingPostingId(null);
    }
  }

  const facts = job.extracted_facts as Record<string, unknown>;
  const reqLangs = Array.isArray(facts.skills_required_languages)
    ? (facts.skills_required_languages as string[])
    : [];
  const reqFrameworks = Array.isArray(facts.skills_required_frameworks)
    ? (facts.skills_required_frameworks as string[])
    : [];
  const reqOther = Array.isArray(facts.skills_required_other)
    ? (facts.skills_required_other as string[])
    : [];
  const niceToHave = Array.isArray(facts.skills_nice_to_have)
    ? (facts.skills_nice_to_have as string[])
    : [];
  const spokenReq = Array.isArray(facts.spoken_languages_required)
    ? (facts.spoken_languages_required as string[])
    : [];
  const minYears = typeof facts.min_years === "number" ? facts.min_years : null;

  return (
    <div className="space-y-6">
      <PageHeader
        backTo="/jobs"
        backLabel="Jobs"
        title={job.title}
        leading={
          <CompanyLogo
            name={job.company_name ?? "Company"}
            logoUrl={job.company_logo_url}
            size="lg"
          />
        }
        badge={
          <>
            <DecisionBadge
              decision={job.filter_decision}
              hasOverride={Boolean(job.override_decision)}
              aiEvaluation={job.ai_evaluation}
            />
            {job.ai_evaluation &&
            !(
              job.filter_decision === "rejected" &&
              !job.override_decision &&
              job.ai_evaluation.decision === "rejected"
            ) ? (
              <MatchScorePill
                percentage={job.ai_evaluation.match_percentage}
                agentName={job.ai_evaluation.agent_name}
              />
            ) : null}
            {job.status === "closed" ? <Badge variant="muted">Closed</Badge> : null}
          </>
        }
        actions={
          <>
            {job.application_id ? (
              <Button asChild size="sm">
                <Link to={`/applications/${job.application_id}`}>
                  Open Application ({(job.application_status ?? "tracked").replace(/_/g, " ")})
                </Link>
              </Button>
            ) : (
              <Button
                size="sm"
                disabled={startApplication.isPending}
                onClick={() => void handleStartApply()}
              >
                {startApplication.isPending ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <Send className="h-3.5 w-3.5" />
                )}
                {startApplication.isPending ? "Opening…" : "Prepare & Apply"}
              </Button>
            )}
            {job.apply_url ? (
              <Button asChild variant="outline" size="sm">
                <a href={job.apply_url} target="_blank" rel="noreferrer">
                  Job portal
                  <ExternalLink className="h-3.5 w-3.5" />
                </a>
              </Button>
            ) : null}
          </>
        }
      />

      {/* Metadata strip */}
      <div className="flex flex-wrap items-center gap-2 text-sm text-muted-foreground">
        {job.company_id && job.company_name ? (
          <Link
            to={`/companies/${job.company_id}`}
            className="font-semibold text-foreground hover:text-primary hover:underline"
          >
            {job.company_name}
          </Link>
        ) : (
          <span className="font-medium text-foreground">
            {job.company_name ?? "Unknown company"}
          </span>
        )}
        {job.department ? <span>· {job.department}</span> : null}
        {job.work_mode ? (
          <Badge variant="outline" className="capitalize">
            {job.work_mode}
          </Badge>
        ) : null}
        {job.employment_type ? (
          <Badge variant="muted" className="capitalize">
            {job.employment_type.replace("_", " ")}
          </Badge>
        ) : null}
        <span className="text-xs tabular-nums" title={formatAbsoluteTime(job.first_seen_at)}>
          · First seen {formatRelativeTime(job.first_seen_at)}
        </span>
      </div>

      {job.locations_raw.length > 0 ? (
        <div className="flex flex-wrap items-center gap-1.5">
          <MapPin className="h-3.5 w-3.5 text-muted-foreground shrink-0" />
          {job.locations_raw.map((loc, idx) => (
            <Badge key={idx} variant="outline" className="text-xs">
              {String(loc.raw ?? "")}
            </Badge>
          ))}
        </div>
      ) : null}

      {/* Main grid: Fitpathy AI, Rule breakdown & Description (left) + Overrides, Facts & Postings (right) */}
      <div className="grid gap-6 lg:grid-cols-3">
        <div className="space-y-6 lg:col-span-2 min-w-0">
          {/* Fitpathy AI Agent Verdict Card */}
          {job.ai_evaluation ? (
            <Card className="border-agent-border/80 bg-card overflow-hidden">
              <CardHeader className="border-b border-border/60 bg-agent-bg/30">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div className="flex items-center gap-3">
                    <FitpathyAvatar size="md" state="active" />
                    <div>
                      <CardTitle>{job.ai_evaluation.agent_name} AI Evaluation</CardTitle>
                      <CardDescription>
                        Second-stage AI verification against your filter profile and candidate
                        background.
                      </CardDescription>
                    </div>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <Badge
                      variant={
                        job.ai_evaluation.decision === "approved_by_fitpathy"
                          ? "fitpathy"
                          : "danger"
                      }
                    >
                      {job.ai_evaluation.decision === "approved_by_fitpathy"
                        ? `Approved by ${job.ai_evaluation.agent_name}`
                        : `Rejected by ${job.ai_evaluation.agent_name}`}
                    </Badge>
                    <span className="font-mono text-xl font-bold tabular-nums text-foreground">
                      {job.ai_evaluation.match_percentage}%
                    </span>
                  </div>
                </div>
              </CardHeader>
              <CardContent className="space-y-4 pt-4 sm:pt-5">
                <div
                  className="h-2.5 w-full overflow-hidden rounded-full bg-surface-subtle"
                  role="progressbar"
                  aria-valuenow={job.ai_evaluation.match_percentage}
                  aria-valuemin={0}
                  aria-valuemax={100}
                  aria-label="Fitpathy match percentage"
                >
                  <div
                    className={cn(
                      "h-full rounded-full transition-all",
                      job.ai_evaluation.match_percentage >= 80
                        ? "bg-status-success"
                        : job.ai_evaluation.match_percentage >= 60
                          ? "bg-agent"
                          : "bg-status-danger",
                    )}
                    style={{ width: `${job.ai_evaluation.match_percentage}%` }}
                  />
                </div>

                <p className="text-sm leading-relaxed text-foreground/95 break-words">
                  {job.ai_evaluation.reason}
                </p>

                {job.ai_evaluation.strengths.length > 0 ||
                job.ai_evaluation.concerns.length > 0 ? (
                  <div className="grid gap-3 sm:grid-cols-2">
                    {job.ai_evaluation.strengths.length > 0 ? (
                      <div className="rounded-xl border border-status-success-border/60 bg-status-success-bg/30 p-3.5 space-y-1.5">
                        <p className="text-xs font-semibold uppercase tracking-wider text-status-success">
                          Strengths
                        </p>
                        <ul className="space-y-1.5 text-xs text-foreground/90">
                          {job.ai_evaluation.strengths.map((item, idx) => (
                            <li key={idx} className="flex items-start gap-1.5 break-words">
                              <CheckCircle2 className="mt-0.5 h-3.5 w-3.5 shrink-0 text-status-success" />
                              <span>{item}</span>
                            </li>
                          ))}
                        </ul>
                      </div>
                    ) : null}

                    {job.ai_evaluation.concerns.length > 0 ? (
                      <div className="rounded-xl border border-status-warning-border/60 bg-status-warning-bg/30 p-3.5 space-y-1.5">
                        <p className="text-xs font-semibold uppercase tracking-wider text-status-warning">
                          Concerns &amp; Gaps
                        </p>
                        <ul className="space-y-1.5 text-xs text-foreground/90">
                          {job.ai_evaluation.concerns.map((item, idx) => (
                            <li key={idx} className="flex items-start gap-1.5 break-words">
                              <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-status-warning" />
                              <span>{item}</span>
                            </li>
                          ))}
                        </ul>
                      </div>
                    ) : null}
                  </div>
                ) : null}

                <p className="text-[11px] text-muted-foreground">
                  Model: <span className="font-mono">{job.ai_evaluation.model_id}</span> · Evaluated{" "}
                  <span title={formatAbsoluteTime(job.ai_evaluation.evaluated_at)}>
                    {formatRelativeTime(job.ai_evaluation.evaluated_at)}
                  </span>{" "}
                  · Stage-1 was{" "}
                  <span className="font-medium text-foreground">
                    {job.ai_evaluation.stage1_decision.replace(/_/g, " ")}
                  </span>
                </p>
              </CardContent>
            </Card>
          ) : null}

          {/* Rule-by-rule evaluation */}
          <Card>
            <CardHeader>
              <CardTitle>Rule Evaluation</CardTitle>
              <CardDescription>
                Deterministic explanation for why this job is{" "}
                <span className="font-medium text-foreground">{job.filter_decision}</span>
                {job.profile_version
                  ? ` (Profile v${job.profile_version}, Rules v${job.rules_version ?? 1})`
                  : ""}
                .
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-3">
              {job.rule_results.length === 0 ? (
                <p className="text-sm text-muted-foreground">
                  Pending evaluation — the background worker will classify this job shortly.
                </p>
              ) : (
                job.rule_results.map((r: RuleResult) => (
                  <div
                    key={r.rule}
                    className={cn(
                      "rounded-xl border p-3.5 space-y-1.5",
                      ruleContainerTone(r.outcome),
                    )}
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex items-center gap-2">
                        <RuleIcon outcome={r.outcome} />
                        <span className="text-sm font-semibold capitalize">
                          {r.rule.replace(/_/g, " ")}
                        </span>
                      </div>
                      <RuleOutcomeBadge outcome={r.outcome} />
                    </div>
                    <p className="text-xs leading-relaxed text-muted-foreground pl-6 break-words">
                      {r.message}
                    </p>
                    {r.evidence ? (
                      <blockquote className="ml-6 border-l-2 border-border pl-2.5 text-xs italic text-muted-foreground break-words">
                        “{r.evidence}”
                      </blockquote>
                    ) : null}
                  </div>
                ))
              )}
            </CardContent>
          </Card>

          {/* Job description */}
          <Card>
            <CardHeader>
              <CardTitle>Job Description</CardTitle>
              <CardDescription>
                Normalized text extracted from the primary ATS posting.
              </CardDescription>
            </CardHeader>
            <CardContent>
              {job.description_text ? (
                <div className="whitespace-pre-wrap break-words text-sm leading-relaxed text-foreground/90">
                  {job.description_text}
                </div>
              ) : (
                <p className="text-sm text-muted-foreground">No description text provided.</p>
              )}
            </CardContent>
          </Card>
        </div>

        <div className="space-y-6 min-w-0">
          {/* Manual Override */}
          <Card>
            <CardHeader>
              <CardTitle>Manual Override</CardTitle>
              <CardDescription>
                Overrides always win over deterministic rules and Fitpathy AI, and persist across
                re-evaluations.
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-3">
              {job.override_decision ? (
                <div className="rounded-xl border border-border bg-surface-subtle/70 p-3 text-xs space-y-1">
                  <p className="font-semibold">
                    Active override: <span className="uppercase">{job.override_decision}</span>
                  </p>
                  {job.override_note ? (
                    <p className="text-muted-foreground break-words">Note: {job.override_note}</p>
                  ) : null}
                </div>
              ) : null}
              <Input
                value={overrideNote}
                onChange={(e) => setOverrideNote(e.target.value)}
                placeholder="Optional note (e.g. Referral available)…"
                aria-label="Override note"
              />
              <div className="grid grid-cols-2 gap-2 sm:flex sm:flex-wrap">
                <Button
                  size="sm"
                  variant="outline"
                  disabled={setOverride.isPending}
                  onClick={() => void handleOverride("relevant")}
                >
                  {pendingDecision === "relevant" ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  ) : (
                    <ThumbsUp className="h-3.5 w-3.5" />
                  )}
                  Mark Relevant
                </Button>
                <Button
                  size="sm"
                  variant="outline"
                  disabled={setOverride.isPending}
                  onClick={() => void handleOverride("rejected")}
                >
                  {pendingDecision === "rejected" ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  ) : (
                    <ThumbsDown className="h-3.5 w-3.5" />
                  )}
                  Mark Rejected
                </Button>
                {job.override_decision ? (
                  <Button
                    size="sm"
                    variant="ghost"
                    className="col-span-2 sm:col-span-1"
                    disabled={deleteOverride.isPending}
                    onClick={() => void handleClearOverride()}
                  >
                    <RotateCcw className="h-3.5 w-3.5" />
                    Reset
                  </Button>
                ) : null}
              </div>
            </CardContent>
          </Card>

          {/* Extracted Facts */}
          <Card>
            <CardHeader>
              <CardTitle>Extracted Facts</CardTitle>
              <CardDescription>Structured signals extracted from the posting.</CardDescription>
            </CardHeader>
            <CardContent className="space-y-3.5 text-xs">
              <div>
                <p className="mb-1 font-semibold uppercase tracking-wider text-[11px] text-muted-foreground">
                  Experience
                </p>
                <p className="text-sm font-semibold text-foreground">
                  {minYears !== null ? `${minYears}+ years required` : "Not specified"}
                </p>
              </div>
              {reqLangs.length > 0 ? (
                <div>
                  <p className="mb-1.5 font-semibold uppercase tracking-wider text-[11px] text-muted-foreground">
                    Required Languages
                  </p>
                  <div className="flex flex-wrap gap-1.5">
                    {reqLangs.map((s) => (
                      <Badge key={s} variant="default">
                        {s}
                      </Badge>
                    ))}
                  </div>
                </div>
              ) : null}
              {reqFrameworks.length > 0 ? (
                <div>
                  <p className="mb-1.5 font-semibold uppercase tracking-wider text-[11px] text-muted-foreground">
                    Frameworks
                  </p>
                  <div className="flex flex-wrap gap-1.5">
                    {reqFrameworks.map((s) => (
                      <Badge key={s} variant="outline">
                        {s}
                      </Badge>
                    ))}
                  </div>
                </div>
              ) : null}
              {reqOther.length > 0 ? (
                <div>
                  <p className="mb-1.5 font-semibold uppercase tracking-wider text-[11px] text-muted-foreground">
                    Tools &amp; Databases
                  </p>
                  <div className="flex flex-wrap gap-1.5">
                    {reqOther.map((s) => (
                      <Badge key={s} variant="muted">
                        {s}
                      </Badge>
                    ))}
                  </div>
                </div>
              ) : null}
              {niceToHave.length > 0 ? (
                <div>
                  <p className="mb-1.5 font-semibold uppercase tracking-wider text-[11px] text-muted-foreground">
                    Nice to Have
                  </p>
                  <div className="flex flex-wrap gap-1.5">
                    {niceToHave.map((s) => (
                      <Badge key={s} variant="muted">
                        {s}
                      </Badge>
                    ))}
                  </div>
                </div>
              ) : null}
              {spokenReq.length > 0 ? (
                <div>
                  <p className="mb-1.5 font-semibold uppercase tracking-wider text-[11px] text-muted-foreground">
                    Required Spoken Languages
                  </p>
                  <div className="flex flex-wrap gap-1.5">
                    {spokenReq.map((lang) => (
                      <Badge key={lang} variant="warning" className="capitalize">
                        {lang}
                      </Badge>
                    ))}
                  </div>
                </div>
              ) : null}
            </CardContent>
          </Card>

          {/* Linked Postings (Deduplication) */}
          <Card>
            <CardHeader>
              <CardTitle>Linked Postings ({job.postings.length})</CardTitle>
              <CardDescription>
                All ATS postings deduplicated into this canonical job.
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-3">
              {job.postings.map((p) => {
                const isUnmerging = unmergingPostingId === p.id;
                return (
                  <div
                    key={p.id}
                    className="rounded-xl border border-border/80 bg-surface-subtle/40 p-3 text-xs space-y-2"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex min-w-0 items-center gap-1.5">
                        {p.source_provider_kind ? (
                          <ProviderBadge kind={p.source_provider_kind as ProviderKind} />
                        ) : null}
                        <Link
                          to={`/sources/${p.source_id}`}
                          className="truncate font-medium hover:text-primary hover:underline"
                        >
                          {p.source_display_name ?? "Source"}
                        </Link>
                      </div>
                      <Badge variant={p.status === "open" ? "success" : "muted"}>{p.status}</Badge>
                    </div>
                    <p className="break-all font-mono text-[11px] text-muted-foreground">
                      ID: {p.external_id}
                      {p.requisition_id ? ` · Req: ${p.requisition_id}` : ""}
                    </p>
                    <div className="flex flex-wrap items-center justify-between gap-2 pt-0.5">
                      <a
                        href={p.posting_url}
                        target="_blank"
                        rel="noreferrer"
                        className="inline-flex items-center gap-1 font-medium text-primary hover:underline"
                      >
                        Open original
                        <ExternalLink className="h-3 w-3" />
                      </a>
                      {job.postings.length > 1 ? (
                        <Button
                          size="sm"
                          variant="ghost"
                          disabled={isUnmerging}
                          onClick={() => void handleUnmerge(p.id)}
                        >
                          {isUnmerging ? (
                            <Loader2 className="h-3 w-3 animate-spin" />
                          ) : (
                            <GitBranch className="h-3 w-3" />
                          )}
                          {isUnmerging ? "Splitting…" : "Unmerge"}
                        </Button>
                      ) : null}
                    </div>
                  </div>
                );
              })}
            </CardContent>
          </Card>
        </div>
      </div>
    </div>
  );
}
