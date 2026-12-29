import {
  AlertCircle,
  AlertTriangle,
  Briefcase,
  CheckCircle2,
  Clock,
  Compass,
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
  Wallet,
  XCircle,
} from "lucide-react";
import { useEffect, useRef, useState } from "react";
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
import { DecisionBadge, getMatchTier, MatchScorePill } from "@/features/jobs/JobsPage";
import { toUiError } from "@/lib/errors";
import {
  formatAbsoluteTime,
  formatCompactRelativeTime,
  formatSalaryRange,
} from "@/lib/format";
import { cn } from "@/lib/utils";

function formatSentenceLabel(raw: string): string {
  const spaced = raw.replace(/_/g, " ");
  return spaced.charAt(0).toUpperCase() + spaced.slice(1);
}

function MatchScoreRing({ percentage }: { percentage: number }) {
  const radius = 32;
  const circumference = 2 * Math.PI * radius;
  const clamped = Math.min(100, Math.max(0, percentage));
  const offset = circumference * (1 - clamped / 100);
  const strokeClass =
    clamped >= 80
      ? "stroke-agent"
      : clamped >= 65
        ? "stroke-status-info"
        : "stroke-status-warning";

  return (
    <div
      className="relative flex h-20 w-20 shrink-0 items-center justify-center"
      role="progressbar"
      aria-valuenow={clamped}
      aria-valuemin={0}
      aria-valuemax={100}
      aria-label="Fitpathy match percentage"
    >
      <svg viewBox="0 0 80 80" className="h-full w-full -rotate-90" aria-hidden="true">
        <circle
          cx="40"
          cy="40"
          r={radius}
          fill="none"
          className="stroke-surface-elevated"
          strokeWidth="6"
        />
        <circle
          cx="40"
          cy="40"
          r={radius}
          fill="none"
          className={cn(strokeClass, "transition-[stroke-dashoffset] duration-300")}
          strokeWidth="6"
          strokeLinecap="round"
          strokeDasharray={circumference}
          strokeDashoffset={offset}
        />
      </svg>
      <span className="absolute font-mono text-lg font-semibold tabular-nums text-foreground">
        {clamped}%
      </span>
    </div>
  );
}

function RuleIcon({ outcome }: { outcome: string }) {
  if (outcome === "pass") {
    return <CheckCircle2 className="h-4 w-4 shrink-0 text-status-success" strokeWidth={1.5} />;
  }
  if (outcome === "reject") {
    return <XCircle className="h-4 w-4 shrink-0 text-status-danger" strokeWidth={1.5} />;
  }
  if (outcome === "unknown") {
    return <HelpCircle className="h-4 w-4 shrink-0 text-status-warning" strokeWidth={1.5} />;
  }
  return <MinusCircle className="h-4 w-4 shrink-0 text-muted-foreground" strokeWidth={1.5} />;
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
  const label = outcome.charAt(0).toUpperCase() + outcome.slice(1);
  return <Badge variant={variant}>{label}</Badge>;
}

function ruleContainerTone(outcome: string): string {
  if (outcome === "reject") return "border-status-danger-border bg-status-danger-bg/50";
  if (outcome === "unknown") return "border-status-warning-border bg-status-warning-bg/50";
  return "border-border bg-surface-subtle/60";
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
  const activeJobIdRef = useRef(jobId);

  useEffect(() => {
    activeJobIdRef.current = jobId;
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
        icon={<AlertCircle className="h-4 w-4" strokeWidth={1.5} />}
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
    if (setOverride.isPending) return;
    const currentId = job.id;
    setPendingDecision(decision);
    try {
      await setOverride.mutateAsync({
        jobId: currentId,
        decision,
        note: overrideNote.trim() || null,
      });
      if (activeJobIdRef.current === currentId) {
        setOverrideNote("");
      }
      toast.success(`Marked job as ${decision}`);
    } catch (err) {
      toast.error(toUiError(err).message);
    } finally {
      if (activeJobIdRef.current === currentId) {
        setPendingDecision(null);
      }
    }
  }

  async function handleClearOverride() {
    if (deleteOverride.isPending) return;
    try {
      await deleteOverride.mutateAsync(job.id);
      toast.success("Manual override cleared");
    } catch (err) {
      toast.error(toUiError(err).message);
    }
  }

  async function handleStartApply() {
    if (startApplication.isPending) return;
    try {
      const res = await startApplication.mutateAsync(job.id);
      navigate(`/applications/${res.application_id}`);
    } catch (err) {
      toast.error(toUiError(err).message);
    }
  }

  async function handleUnmerge(postingId: string) {
    if (unmergingPostingId !== null) return;
    const currentId = job.id;
    setUnmergingPostingId(postingId);
    try {
      const res = await unmergePosting.mutateAsync({ jobId: currentId, postingId });
      toast.success("Posting split into a separate canonical job");
      navigate(`/jobs/${res.new_job_id}`);
    } catch (err) {
      toast.error(toUiError(err).message);
    } finally {
      if (activeJobIdRef.current === currentId) {
        setUnmergingPostingId(null);
      }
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
  const salary = formatSalaryRange(
    job.salary_min,
    job.salary_max,
    job.salary_currency,
    job.salary_interval,
  );
  const unknownRules = job.rule_results.filter((r) => r.outcome === "unknown");

  const aiTier = job.ai_evaluation ? getMatchTier(job.ai_evaluation.match_percentage) : null;
  const recommendationText = job.ai_evaluation
    ? job.ai_evaluation.match_percentage >= 80
      ? "High-alignment opportunity. Prepare a tailored RenderCV highlighting the matched core stack and submit directly through the ATS portal."
      : job.ai_evaluation.match_percentage >= 65
        ? "Solid fit with minor gaps. Emphasize transferable production projects in your cover letter to address the concerns listed above."
        : "Lower match against your current profile criteria. Review the concerns and rule checks below before spending time tailoring documents."
    : unknownRules.length > 0
      ? `Verify ${unknownRules.map((r) => r.rule.replace(/_/g, " ")).join(", ")} in the job description before applying.`
      : null;

  return (
    <div className="space-y-5">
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
                showTier
              />
            ) : null}
            {job.status === "closed" ? <Badge variant="muted">Closed</Badge> : null}
          </>
        }
        actions={
          <>
            {job.application_id ? (
              <Button asChild variant="brand" size="sm">
                <Link to={`/applications/${job.application_id}`}>
                  Open Application ({(job.application_status ?? "tracked").replace(/_/g, " ")})
                </Link>
              </Button>
            ) : (
              <Button
                variant="brand"
                size="sm"
                disabled={startApplication.isPending}
                onClick={() => void handleStartApply()}
              >
                {startApplication.isPending ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <Send className="h-3.5 w-3.5" strokeWidth={1.5} />
                )}
                {startApplication.isPending ? "Opening…" : "Prepare & Apply"}
              </Button>
            )}
            {job.apply_url ? (
              <Button asChild variant="outline" size="sm">
                <a href={job.apply_url} target="_blank" rel="noreferrer">
                  Job portal
                  <ExternalLink className="h-3.5 w-3.5" strokeWidth={1.5} />
                </a>
              </Button>
            ) : null}
          </>
        }
      />

      {/* Structured Role Conditions Strip */}
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <div className="rounded-[12px] border border-border bg-card px-3.5 py-3 space-y-1">
          <p className="inline-flex items-center gap-1.5 text-xs text-muted-foreground">
            <Briefcase className="h-3.5 w-3.5" strokeWidth={1.5} />
            Company &amp; team
          </p>
          <p className="truncate text-sm font-medium text-foreground">
            {job.company_id && job.company_name ? (
              <Link to={`/companies/${job.company_id}`} className="hover:text-brand hover:underline">
                {job.company_name}
              </Link>
            ) : (
              job.company_name ?? "Unknown company"
            )}
            {job.department ? (
              <span className="font-normal text-muted-foreground"> · {job.department}</span>
            ) : null}
          </p>
        </div>

        <div className="rounded-[12px] border border-border bg-card px-3.5 py-3 space-y-1">
          <p className="inline-flex items-center gap-1.5 text-xs text-muted-foreground">
            <MapPin className="h-3.5 w-3.5" strokeWidth={1.5} />
            Location &amp; mode
          </p>
          <p className="truncate text-sm font-medium text-foreground">
            {job.locations_raw.length > 0
              ? String(job.locations_raw[0]?.raw ?? "Specified")
              : job.countries.join(", ") || "Not specified"}
            {job.work_mode ? (
              <span className="ml-1.5 capitalize font-normal text-muted-foreground">
                · {job.work_mode}
              </span>
            ) : null}
          </p>
        </div>

        <div className="rounded-[12px] border border-border bg-card px-3.5 py-3 space-y-1">
          <p className="inline-flex items-center gap-1.5 text-xs text-muted-foreground">
            <Clock className="h-3.5 w-3.5" strokeWidth={1.5} />
            Experience &amp; type
          </p>
          <p className="truncate text-sm font-medium text-foreground">
            {minYears !== null ? `${minYears}+ years` : "Unspecified"}
            {job.employment_type ? (
              <span className="font-normal text-muted-foreground">
                {" "}
                · {formatSentenceLabel(job.employment_type)}
              </span>
            ) : null}
          </p>
        </div>

        <div className="rounded-[12px] border border-border bg-card px-3.5 py-3 space-y-1">
          <p className="inline-flex items-center gap-1.5 text-xs text-muted-foreground">
            <Wallet className="h-3.5 w-3.5" strokeWidth={1.5} />
            Compensation &amp; age
          </p>
          <p
            className="truncate font-mono text-sm font-medium tabular-nums text-foreground"
            title={formatAbsoluteTime(job.first_seen_at)}
          >
            {salary ? <span className="text-agent">{salary}</span> : "Not listed"}
            <span className="font-sans text-xs font-normal text-muted-foreground">
              {" "}
              · {formatCompactRelativeTime(job.first_seen_at)}
            </span>
          </p>
        </div>
      </div>

      {/* Main dossier grid */}
      <div className="grid gap-6 lg:grid-cols-3">
        <div className="space-y-5 lg:col-span-2 min-w-0">
          {/* Fitpathy AI Evaluation Dossier with Visual Match Ring */}
          {job.ai_evaluation && aiTier ? (
            <Card className="overflow-hidden border-agent-border">
              <CardHeader className="border-b border-border bg-surface-subtle/60 pb-4">
                <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
                  <div className="flex items-center gap-4 min-w-0">
                    <MatchScoreRing percentage={job.ai_evaluation.match_percentage} />
                    <div className="min-w-0 space-y-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <FitpathyAvatar size="xs" state="active" />
                        <CardTitle>{job.ai_evaluation.agent_name} AI Evaluation</CardTitle>
                        <Badge variant={aiTier.badgeVariant}>{aiTier.label} match</Badge>
                      </div>
                      <CardDescription>
                        Structured compatibility breakdown against your profile and background
                      </CardDescription>
                      <p className="font-mono text-[11px] text-muted-foreground">
                        {job.ai_evaluation.model_id} · Evaluated{" "}
                        <span title={formatAbsoluteTime(job.ai_evaluation.evaluated_at)}>
                          {formatCompactRelativeTime(job.ai_evaluation.evaluated_at)}
                        </span>{" "}
                        · Stage 1: {job.ai_evaluation.stage1_decision.replace(/_/g, " ")}
                      </p>
                    </div>
                  </div>

                  <Badge
                    variant={
                      job.ai_evaluation.decision === "approved_by_fitpathy"
                        ? "fitpathy"
                        : "danger"
                    }
                    className="self-start sm:self-center shrink-0"
                  >
                    {job.ai_evaluation.decision === "approved_by_fitpathy"
                      ? `Approved by ${job.ai_evaluation.agent_name}`
                      : `Rejected by ${job.ai_evaluation.agent_name}`}
                  </Badge>
                </div>
              </CardHeader>

              <CardContent className="space-y-4 pt-5">
                <div className="space-y-1">
                  <p className="text-xs font-medium text-muted-foreground">Assessment summary</p>
                  <p className="text-sm leading-6 text-foreground break-words">
                    {job.ai_evaluation.reason}
                  </p>
                </div>

                {job.ai_evaluation.strengths.length > 0 ||
                job.ai_evaluation.concerns.length > 0 ? (
                  <div className="grid gap-3 sm:grid-cols-2">
                    {job.ai_evaluation.strengths.length > 0 ? (
                      <div className="rounded-[10px] border border-status-success-border bg-status-success-bg/50 p-3.5 space-y-2">
                        <p className="text-xs font-semibold text-status-success">
                          Why it matches
                        </p>
                        <ul className="space-y-1.5 text-xs leading-5 text-foreground">
                          {job.ai_evaluation.strengths.map((item, idx) => (
                            <li key={idx} className="flex items-start gap-2 break-words">
                              <CheckCircle2
                                className="mt-0.5 h-3.5 w-3.5 shrink-0 text-status-success"
                                strokeWidth={1.5}
                              />
                              <span>{item}</span>
                            </li>
                          ))}
                        </ul>
                      </div>
                    ) : null}

                    {job.ai_evaluation.concerns.length > 0 ? (
                      <div className="rounded-[10px] border border-status-warning-border bg-status-warning-bg/50 p-3.5 space-y-2">
                        <p className="text-xs font-semibold text-status-warning">
                          Missing skills &amp; concerns
                        </p>
                        <ul className="space-y-1.5 text-xs leading-5 text-foreground">
                          {job.ai_evaluation.concerns.map((item, idx) => (
                            <li key={idx} className="flex items-start gap-2 break-words">
                              <AlertTriangle
                                className="mt-0.5 h-3.5 w-3.5 shrink-0 text-status-warning"
                                strokeWidth={1.5}
                              />
                              <span>{item}</span>
                            </li>
                          ))}
                        </ul>
                      </div>
                    ) : null}
                  </div>
                ) : null}

                {recommendationText ? (
                  <div className="flex items-start gap-2.5 rounded-[10px] border border-border bg-surface-subtle px-3.5 py-3 text-xs leading-5 text-foreground-secondary">
                    <Compass className="mt-0.5 h-4 w-4 shrink-0 text-brand" strokeWidth={1.5} />
                    <div>
                      <span className="font-medium text-foreground">Recommendation: </span>
                      <span>{recommendationText}</span>
                    </div>
                  </div>
                ) : null}
              </CardContent>
            </Card>
          ) : null}

          {/* Rule-by-rule evaluation */}
          <Card>
            <CardHeader className="border-b border-border pb-4">
              <CardTitle>Rule Evaluation</CardTitle>
              <CardDescription>
                Deterministic decision:{" "}
                <span className="font-medium text-foreground">{job.filter_decision}</span>
                {job.profile_version
                  ? ` · Profile v${job.profile_version}, Rules v${job.rules_version ?? 1}`
                  : ""}
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-2.5 pt-4">
              {job.rule_results.length === 0 ? (
                <p className="text-sm text-muted-foreground">
                  Pending evaluation — the background worker will classify this job shortly.
                </p>
              ) : (
                job.rule_results.map((r: RuleResult) => (
                  <div
                    key={r.rule}
                    className={cn(
                      "rounded-[10px] border p-3.5 space-y-1.5",
                      ruleContainerTone(r.outcome),
                    )}
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex items-center gap-2">
                        <RuleIcon outcome={r.outcome} />
                        <span className="text-sm font-medium text-foreground">
                          {formatSentenceLabel(r.rule)}
                        </span>
                      </div>
                      <RuleOutcomeBadge outcome={r.outcome} />
                    </div>
                    <p className="pl-6 text-xs leading-5 text-foreground-secondary break-words">
                      {r.message}
                    </p>
                    {r.evidence ? (
                      <blockquote className="ml-6 border-l-2 border-brand/50 pl-2.5 text-xs leading-5 text-muted-foreground break-words">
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
            <CardHeader className="border-b border-border pb-4">
              <CardTitle>Job description</CardTitle>
              <CardDescription>
                Normalized text extracted from the primary ATS posting
              </CardDescription>
            </CardHeader>
            <CardContent className="pt-5">
              {job.description_text ? (
                <div className="max-w-[74ch] whitespace-pre-wrap break-words text-sm leading-6 text-foreground-secondary">
                  {job.description_text}
                </div>
              ) : (
                <p className="text-sm text-muted-foreground">No description text provided</p>
              )}
            </CardContent>
          </Card>
        </div>

        {/* Sticky Right-Hand Sidebar */}
        <div className="space-y-5 min-w-0 lg:sticky lg:top-20 lg:self-start">
          {/* Required & Preferred Skills Matrix */}
          <Card>
            <CardHeader className="border-b border-border pb-4">
              <CardTitle>Skills &amp; requirements</CardTitle>
              <CardDescription>Structured signals parsed from the job description</CardDescription>
            </CardHeader>
            <CardContent className="space-y-4 pt-4 text-xs">
              <div>
                <p className="mb-1 text-xs text-muted-foreground">Experience floor</p>
                <p className="font-mono text-sm font-medium text-foreground">
                  {minYears !== null ? `${minYears}+ years required` : "Not specified"}
                </p>
              </div>
              {reqLangs.length > 0 ? (
                <div>
                  <p className="mb-1.5 text-xs text-muted-foreground">Required languages</p>
                  <div className="flex flex-wrap gap-1.5">
                    {reqLangs.map((s) => (
                      <Badge key={s} variant="default" className="font-mono">
                        {s}
                      </Badge>
                    ))}
                  </div>
                </div>
              ) : null}
              {reqFrameworks.length > 0 ? (
                <div>
                  <p className="mb-1.5 text-xs text-muted-foreground">Required frameworks</p>
                  <div className="flex flex-wrap gap-1.5">
                    {reqFrameworks.map((s) => (
                      <Badge key={s} variant="info" className="font-mono">
                        {s}
                      </Badge>
                    ))}
                  </div>
                </div>
              ) : null}
              {reqOther.length > 0 ? (
                <div>
                  <p className="mb-1.5 text-xs text-muted-foreground">Tools &amp; platforms</p>
                  <div className="flex flex-wrap gap-1.5">
                    {reqOther.map((s) => (
                      <Badge key={s} variant="secondary" className="font-mono">
                        {s}
                      </Badge>
                    ))}
                  </div>
                </div>
              ) : null}
              {niceToHave.length > 0 ? (
                <div>
                  <p className="mb-1.5 text-xs text-muted-foreground">Preferred skills</p>
                  <div className="flex flex-wrap gap-1.5">
                    {niceToHave.map((s) => (
                      <Badge key={s} variant="outline" className="font-mono">
                        {s}
                      </Badge>
                    ))}
                  </div>
                </div>
              ) : null}
              {spokenReq.length > 0 ? (
                <div>
                  <p className="mb-1.5 text-xs text-muted-foreground">Spoken languages</p>
                  <div className="flex flex-wrap gap-1.5">
                    {spokenReq.map((lang) => (
                      <Badge key={lang} variant="warning">
                        {formatSentenceLabel(lang)}
                      </Badge>
                    ))}
                  </div>
                </div>
              ) : null}
              {job.locations_raw.length > 1 ? (
                <div>
                  <p className="mb-1.5 text-xs text-muted-foreground">All listed locations</p>
                  <div className="flex flex-wrap gap-1.5">
                    {job.locations_raw.map((loc, idx) => (
                      <Badge key={idx} variant="muted">
                        {String(loc.raw ?? "")}
                      </Badge>
                    ))}
                  </div>
                </div>
              ) : null}
            </CardContent>
          </Card>

          {/* Manual Override */}
          <Card>
            <CardHeader className="border-b border-border pb-4">
              <CardTitle>Manual override</CardTitle>
              <CardDescription>
                Overrides persist across rule and Fitpathy re-evaluations
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-3 pt-4">
              {job.override_decision ? (
                <div className="rounded-[8px] border border-brand-border bg-brand-subtle p-3 text-xs space-y-1">
                  <p className="font-medium text-foreground">
                    Active override:{" "}
                    <span>{formatSentenceLabel(job.override_decision)}</span>
                  </p>
                  {job.override_note ? (
                    <p className="text-muted-foreground break-words">Note: {job.override_note}</p>
                  ) : null}
                </div>
              ) : null}
              <Input
                value={overrideNote}
                onChange={(e) => setOverrideNote(e.target.value)}
                placeholder="Optional note (e.g. Referral available)"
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
                    <ThumbsUp className="h-3.5 w-3.5" strokeWidth={1.5} />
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
                    <ThumbsDown className="h-3.5 w-3.5" strokeWidth={1.5} />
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
                    <RotateCcw className="h-3.5 w-3.5" strokeWidth={1.5} />
                    Reset
                  </Button>
                ) : null}
              </div>
            </CardContent>
          </Card>

          {/* Linked Postings */}
          <Card>
            <CardHeader className="border-b border-border pb-4">
              <CardTitle>Linked postings ({job.postings.length})</CardTitle>
              <CardDescription>
                ATS postings deduplicated into this canonical job
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-3 pt-4">
              {job.postings.map((p) => {
                const isUnmerging = unmergingPostingId === p.id;
                return (
                  <div
                    key={p.id}
                    className="rounded-[10px] border border-border bg-surface-subtle p-3 text-xs space-y-2"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex min-w-0 items-center gap-1.5">
                        {p.source_provider_kind ? (
                          <ProviderBadge kind={p.source_provider_kind as ProviderKind} />
                        ) : null}
                        <Link
                          to={`/sources/${p.source_id}`}
                          className="truncate font-medium text-foreground hover:text-brand hover:underline"
                        >
                          {p.source_display_name ?? "Source"}
                        </Link>
                      </div>
                      <Badge variant={p.status === "open" ? "success" : "muted"}>{p.status}</Badge>
                    </div>
                    <p className="break-all font-mono text-xs text-muted-foreground">
                      ID: {p.external_id}
                      {p.requisition_id ? ` · Req: ${p.requisition_id}` : ""}
                    </p>
                    <div className="flex flex-wrap items-center justify-between gap-2 pt-0.5">
                      <a
                        href={p.posting_url}
                        target="_blank"
                        rel="noreferrer"
                        className="inline-flex items-center gap-1 font-medium text-brand hover:underline"
                      >
                        Open original
                        <ExternalLink className="h-3 w-3" strokeWidth={1.5} />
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
                            <GitBranch className="h-3 w-3" strokeWidth={1.5} />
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
