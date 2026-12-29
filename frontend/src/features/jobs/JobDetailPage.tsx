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
import { DecisionBadge, MatchScorePill } from "@/features/jobs/JobsPage";
import { toUiError } from "@/lib/errors";
import { formatAbsoluteTime, formatCompactRelativeTime } from "@/lib/format";
import { cn } from "@/lib/utils";

function formatSentenceLabel(raw: string): string {
  const spaced = raw.replace(/_/g, " ");
  return spaced.charAt(0).toUpperCase() + spaced.slice(1);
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
  return "border-border bg-surface-subtle/40";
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

      {/* Metadata strip */}
      <div className="flex flex-wrap items-center gap-2 rounded-[12px] border border-border bg-card px-4 py-3 text-sm text-muted-foreground">
        {job.company_id && job.company_name ? (
          <Link
            to={`/companies/${job.company_id}`}
            className="font-medium text-foreground hover:text-brand hover:underline"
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
          <Badge variant="muted">
            {formatSentenceLabel(job.employment_type)}
          </Badge>
        ) : null}
        <span
          className="font-mono text-xs tabular-nums"
          title={formatAbsoluteTime(job.first_seen_at)}
        >
          · First seen {formatCompactRelativeTime(job.first_seen_at)}
        </span>
        {job.locations_raw.length > 0 ? (
          <span className="ml-auto inline-flex flex-wrap items-center gap-1.5">
            <MapPin className="h-3.5 w-3.5 text-muted-foreground shrink-0" strokeWidth={1.5} />
            {job.locations_raw.map((loc, idx) => (
              <Badge key={idx} variant="secondary">
                {String(loc.raw ?? "")}
              </Badge>
            ))}
          </span>
        ) : null}
      </div>

      {/* Main dossier grid */}
      <div className="grid gap-6 lg:grid-cols-3">
        <div className="space-y-6 lg:col-span-2 min-w-0">
          {/* Fitpathy Evaluation Dossier — Moment #2 */}
          {job.ai_evaluation ? (
            <Card className="overflow-hidden border-agent-border border-l-[3px] border-l-agent">
              <CardHeader className="border-b border-border bg-surface-subtle/30">
                <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                  <div className="flex min-w-0 items-center gap-3">
                    <FitpathyAvatar size="md" state="active" />
                    <div className="min-w-0">
                      <CardTitle>{job.ai_evaluation.agent_name} AI Evaluation</CardTitle>
                      <CardDescription>
                        Compatibility assessment against your filter profile and background
                      </CardDescription>
                    </div>
                  </div>
                  <div className="flex shrink-0 items-center gap-3">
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
                    <span className="font-mono text-3xl font-medium tracking-[-0.03em] tabular-nums text-foreground">
                      {job.ai_evaluation.match_percentage}%
                    </span>
                  </div>
                </div>
              </CardHeader>
              <CardContent className="space-y-4 pt-5">
                <div
                  className="h-1.5 w-full overflow-hidden rounded-full bg-surface-subtle"
                  role="progressbar"
                  aria-valuenow={job.ai_evaluation.match_percentage}
                  aria-valuemin={0}
                  aria-valuemax={100}
                  aria-label="Fitpathy match percentage"
                >
                  <div
                    className={cn(
                      "h-full w-full transition-transform duration-300 origin-left",
                      job.ai_evaluation.match_percentage >= 80
                        ? "bg-status-success"
                        : job.ai_evaluation.match_percentage >= 60
                          ? "bg-agent"
                          : "bg-status-danger",
                    )}
                    style={{ transform: `scaleX(${job.ai_evaluation.match_percentage / 100})` }}
                  />
                </div>

                <p className="text-sm leading-6 text-foreground break-words">
                  {job.ai_evaluation.reason}
                </p>

                {job.ai_evaluation.strengths.length > 0 ||
                job.ai_evaluation.concerns.length > 0 ? (
                  <div className="grid gap-3 sm:grid-cols-2">
                    {job.ai_evaluation.strengths.length > 0 ? (
                      <div className="rounded-[10px] border border-status-success-border bg-status-success-bg/50 p-3.5 space-y-2">
                        <p className="text-xs font-medium text-status-success">Strengths</p>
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
                        <p className="text-xs font-medium text-status-warning">
                          Concerns &amp; gaps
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

                <p className="border-t border-border pt-3 font-mono text-xs text-muted-foreground">
                  {job.ai_evaluation.model_id} · Evaluated{" "}
                  <span title={formatAbsoluteTime(job.ai_evaluation.evaluated_at)}>
                    {formatCompactRelativeTime(job.ai_evaluation.evaluated_at)}
                  </span>{" "}
                  · Stage 1: {job.ai_evaluation.stage1_decision.replace(/_/g, " ")}
                </p>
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
            <CardContent className="space-y-2.5 pt-5">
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
                      <blockquote className="ml-6 border-l-2 border-brand/40 pl-2.5 text-xs leading-5 text-muted-foreground break-words">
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
                <div className="max-w-[72ch] whitespace-pre-wrap break-words text-sm leading-6 text-foreground-secondary">
                  {job.description_text}
                </div>
              ) : (
                <p className="text-sm text-muted-foreground">No description text provided</p>
              )}
            </CardContent>
          </Card>
        </div>

        <div className="space-y-6 min-w-0 lg:sticky lg:top-20 lg:self-start">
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
                    <span className="capitalize">{job.override_decision.replace(/_/g, " ")}</span>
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

          {/* Extracted Facts */}
          <Card>
            <CardHeader className="border-b border-border pb-4">
              <CardTitle>Extracted facts</CardTitle>
              <CardDescription>Structured signals parsed from the posting</CardDescription>
            </CardHeader>
            <CardContent className="space-y-4 pt-4 text-xs">
              <div>
                <p className="mb-1 text-xs text-muted-foreground">Experience</p>
                <p className="font-mono text-sm font-medium text-foreground">
                  {minYears !== null ? `${minYears}+ years required` : "Not specified"}
                </p>
              </div>
              {reqLangs.length > 0 ? (
                <div>
                  <p className="mb-1.5 text-xs text-muted-foreground">Required languages</p>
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
                  <p className="mb-1.5 text-xs text-muted-foreground">Frameworks</p>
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
                  <p className="mb-1.5 text-xs text-muted-foreground">Tools &amp; databases</p>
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
                  <p className="mb-1.5 text-xs text-muted-foreground">Nice to have</p>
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
                  <p className="mb-1.5 text-xs text-muted-foreground">Required spoken languages</p>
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
                    className="rounded-[10px] border border-border bg-surface-subtle/45 p-3 text-xs space-y-2"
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
