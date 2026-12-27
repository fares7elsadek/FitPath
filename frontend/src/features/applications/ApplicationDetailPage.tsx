import {
  AlertCircle,
  CalendarPlus,
  Check,
  CheckCircle2,
  Copy,
  Download,
  ExternalLink,
  FileCode2,
  FileText,
  Plus,
  Save,
  Send,
  Settings2,
  Trash2,
} from "lucide-react";
import { useEffect, useState, type FormEvent } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { toast } from "sonner";

import {
  triggerBlobDownload,
  useAddNoteMutation,
  useApplicationDetailQuery,
  useApplicationPromptQuery,
  useCreateInterviewMutation,
  useDeleteApplicationMutation,
  useDeleteInterviewMutation,
  useGenerateDocumentPdfMutation,
  useSaveDocumentYamlMutation,
  useUpdateApplicationMutation,
  useUpdateInterviewMutation,
} from "@/api/queries/applications";
import type {
  ApplicationStatus,
  DocumentType,
  InterviewKind,
  InterviewOutcome,
} from "@/api/types";
import { CompanyLogo } from "@/components/common/CompanyLogo";
import { ConfirmDialog } from "@/components/common/ConfirmDialog";
import { EmptyState } from "@/components/common/EmptyState";
import { PageHeader } from "@/components/common/PageHeader";
import { SegmentedTabs } from "@/components/common/SegmentedTabs";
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
import { Textarea } from "@/components/ui/textarea";
import { ApplicationStatusBadge } from "@/features/applications/ApplicationsPage";
import { APPLICATION_STATUS_LIST } from "@/features/applications/status-meta";
import { toUiError } from "@/lib/errors";
import { formatAbsoluteTime, formatRelativeTime } from "@/lib/format";

type WorkspaceTab = "prepare" | "tracking" | "description";

export function ApplicationDetailPage() {
  const { applicationId } = useParams<{ applicationId: string }>();
  const navigate = useNavigate();

  const detailQuery = useApplicationDetailQuery(applicationId);
  const promptQuery = useApplicationPromptQuery(applicationId);

  const updateApp = useUpdateApplicationMutation();
  const deleteApp = useDeleteApplicationMutation();
  const saveYaml = useSaveDocumentYamlMutation();
  const generatePdf = useGenerateDocumentPdfMutation();
  const createInterview = useCreateInterviewMutation();
  const updateInterview = useUpdateInterviewMutation();
  const deleteInterview = useDeleteInterviewMutation();
  const addNote = useAddNoteMutation();

  const [activeTab, setActiveTab] = useState<WorkspaceTab | null>(null);
  const [copiedPrompt, setCopiedPrompt] = useState(false);

  const [cvYaml, setCvYaml] = useState("");
  const [clYaml, setClYaml] = useState("");
  const [cvError, setCvError] = useState<string | null>(null);
  const [clError, setClError] = useState<string | null>(null);
  const [yamlInitialized, setYamlInitialized] = useState(false);

  const [trackingForm, setTrackingForm] = useState({
    recruiter_name: "",
    recruiter_email: "",
    recruiter_url: "",
    salary_expected: "",
    salary_offered: "",
    next_follow_up_at: "",
    notes: "",
  });

  const [newInterview, setNewInterview] = useState({
    round_name: "",
    kind: "technical" as InterviewKind,
    scheduled_at: "",
    interviewer_name: "",
    meeting_url: "",
    notes: "",
  });
  const [noteInput, setNoteInput] = useState("");
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [confirmMarkApplied, setConfirmMarkApplied] = useState(false);

  useEffect(() => {
    const app = detailQuery.data;
    if (!app) return;
    if (activeTab === null) {
      setActiveTab(app.status === "preparing" ? "prepare" : "tracking");
    }
    if (!yamlInitialized) {
      setCvYaml(app.cv_document?.yaml_content ?? "");
      setClYaml(app.cover_letter_document?.yaml_content ?? "");
      setYamlInitialized(true);
    }
    setTrackingForm({
      recruiter_name: app.recruiter_name ?? "",
      recruiter_email: app.recruiter_email ?? "",
      recruiter_url: app.recruiter_url ?? "",
      salary_expected: app.salary_expected ?? "",
      salary_offered: app.salary_offered ?? "",
      next_follow_up_at: app.next_follow_up_at ? app.next_follow_up_at.slice(0, 16) : "",
      notes: app.notes ?? "",
    });
  }, [detailQuery.data, activeTab, yamlInitialized]);

  if (detailQuery.isLoading) {
    return (
      <div className="space-y-4">
        <Skeleton className="h-10 w-72" />
        <Skeleton className="h-80 w-full" />
      </div>
    );
  }

  if (detailQuery.isError || !detailQuery.data) {
    return (
      <EmptyState
        icon={<AlertCircle className="h-5 w-5" />}
        title="Application not found"
        description="This application may have been deleted."
        action={
          <Button asChild variant="outline" size="sm">
            <Link to="/applications">Back to Applications</Link>
          </Button>
        }
      />
    );
  }

  const app = detailQuery.data;
  const currentTab: WorkspaceTab = activeTab ?? "prepare";

  async function handleCopyPrompt() {
    const text = promptQuery.data?.rendered_prompt;
    if (!text) return;
    await navigator.clipboard.writeText(text);
    setCopiedPrompt(true);
    toast.success("Prompt copied — paste it into your AI assistant");
    window.setTimeout(() => setCopiedPrompt(false), 2000);
  }

  async function handleSaveYaml(docType: DocumentType) {
    const content = docType === "cv" ? cvYaml : clYaml;
    const docLabel = docType === "cv" ? "CV YAML" : "Cover Letter text";
    if (!content.trim()) {
      toast.error(`Paste your ${docLabel} first.`);
      return;
    }
    if (docType === "cv") setCvError(null);
    else setClError(null);

    try {
      const saved = await saveYaml.mutateAsync({
        applicationId: app.id,
        docType,
        yamlContent: content,
      });
      toast.success(`Saved ${docLabel} (v${saved.version})`);
    } catch (err) {
      const msg = toUiError(err).message;
      if (docType === "cv") setCvError(msg);
      else setClError(msg);
      toast.error(docType === "cv" ? "YAML validation failed" : "Cover letter validation failed");
    }
  }

  async function handleGeneratePdf(docType: DocumentType) {
    const content = docType === "cv" ? cvYaml : clYaml;
    const docLabel = docType === "cv" ? "CV YAML" : "Cover Letter text";
    if (!content.trim()) {
      toast.error(`Paste your ${docLabel} first.`);
      return;
    }
    if (docType === "cv") setCvError(null);
    else setClError(null);

    try {
      const { blob, filename } = await generatePdf.mutateAsync({
        applicationId: app.id,
        docType,
        yamlContent: content,
        saveYaml: true,
      });
      triggerBlobDownload(blob, filename);
      toast.success(`Downloaded ${filename}`);
    } catch (err) {
      const msg = toUiError(err).message;
      if (docType === "cv") setCvError(msg);
      else setClError(msg);
      toast.error("PDF generation failed — check error details below the editor");
    }
  }

  async function handleStatusChange(nextStatus: ApplicationStatus) {
    try {
      await updateApp.mutateAsync({
        applicationId: app.id,
        body: { status: nextStatus },
      });
      toast.success(`Status updated to ${nextStatus.replace(/_/g, " ")}`);
      if (nextStatus === "applied") {
        setActiveTab("tracking");
      }
    } catch (err) {
      toast.error(toUiError(err).message);
    }
  }

  function handleMarkAppliedClick() {
    const hasCvDownloaded = Boolean(app.cv_document?.last_generated_at);
    const hasCvSaved = Boolean(app.cv_document?.yaml_content || cvYaml.trim());
    if (!hasCvSaved || !hasCvDownloaded) {
      setConfirmMarkApplied(true);
      return;
    }
    void handleStatusChange("applied");
  }

  async function handleSaveTracking(event: FormEvent) {
    event.preventDefault();
    try {
      await updateApp.mutateAsync({
        applicationId: app.id,
        body: {
          recruiter_name: trackingForm.recruiter_name || null,
          recruiter_email: trackingForm.recruiter_email || null,
          recruiter_url: trackingForm.recruiter_url || null,
          salary_expected: trackingForm.salary_expected || null,
          salary_offered: trackingForm.salary_offered || null,
          next_follow_up_at: trackingForm.next_follow_up_at
            ? new Date(trackingForm.next_follow_up_at).toISOString()
            : null,
          notes: trackingForm.notes || null,
        },
      });
      toast.success("Tracking details saved");
    } catch (err) {
      toast.error(toUiError(err).message);
    }
  }

  async function handleAddInterview(event: FormEvent) {
    event.preventDefault();
    if (!newInterview.round_name.trim()) return;
    try {
      await createInterview.mutateAsync({
        applicationId: app.id,
        body: {
          round_name: newInterview.round_name.trim(),
          kind: newInterview.kind,
          scheduled_at: newInterview.scheduled_at
            ? new Date(newInterview.scheduled_at).toISOString()
            : null,
          interviewer_name: newInterview.interviewer_name.trim() || null,
          meeting_url: newInterview.meeting_url.trim() || null,
          outcome: "pending",
          notes: newInterview.notes.trim() || null,
        },
      });
      setNewInterview({
        round_name: "",
        kind: "technical",
        scheduled_at: "",
        interviewer_name: "",
        meeting_url: "",
        notes: "",
      });
      toast.success("Interview round added");
    } catch (err) {
      toast.error(toUiError(err).message);
    }
  }

  async function handleAddNote(event: FormEvent) {
    event.preventDefault();
    if (!noteInput.trim()) return;
    try {
      await addNote.mutateAsync({ applicationId: app.id, message: noteInput.trim() });
      setNoteInput("");
      toast.success("Timeline note added");
    } catch (err) {
      toast.error(toUiError(err).message);
    }
  }

  async function handleDeleteApp() {
    try {
      await deleteApp.mutateAsync(app.id);
      toast.success("Application deleted");
      navigate("/applications", { replace: true });
    } catch (err) {
      toast.error(toUiError(err).message);
    }
  }

  const descriptionLine = [
    app.company_name,
    app.location_summary,
    app.applied_at ? `Applied ${formatRelativeTime(app.applied_at)}` : null,
  ]
    .filter(Boolean)
    .join(" · ");

  return (
    <div className="space-y-6">
      <PageHeader
        backTo="/applications"
        backLabel="Applications"
        trailingBreadcrumb={
          app.job_id ? (
            <Link
              to={`/jobs/${app.job_id}`}
              className="font-medium text-primary hover:underline"
            >
              View canonical job →
            </Link>
          ) : null
        }
        leading={<CompanyLogo name={app.company_name} logoUrl={app.company_logo_url} size="lg" />}
        title={app.job_title}
        description={descriptionLine}
        badge={<ApplicationStatusBadge status={app.status} />}
        actions={
          <>
            <Select
              aria-label="Application status"
              value={app.status}
              disabled={updateApp.isPending}
              onChange={(e) => void handleStatusChange(e.target.value as ApplicationStatus)}
            >
              {APPLICATION_STATUS_LIST.map((s) => (
                <option key={s.value} value={s.value}>
                  {s.label}
                </option>
              ))}
            </Select>

            {app.job_url ? (
              <Button asChild variant="outline" size="sm">
                <a href={app.job_url} target="_blank" rel="noreferrer">
                  Open Job Link
                  <ExternalLink className="h-3.5 w-3.5" />
                </a>
              </Button>
            ) : null}

            {app.status === "preparing" ? (
              <Button size="sm" onClick={handleMarkAppliedClick} disabled={updateApp.isPending}>
                <Send className="h-3.5 w-3.5" />
                Mark as Applied
              </Button>
            ) : null}

            <Button
              variant="ghost"
              size="icon"
              aria-label="Delete application"
              onClick={() => setConfirmDelete(true)}
            >
              <Trash2 className="h-4 w-4 text-muted-foreground hover:text-destructive" />
            </Button>
          </>
        }
      />

      {/* Workspace Tabs */}
      <SegmentedTabs<WorkspaceTab>
        ariaLabel="Application workspace sections"
        value={currentTab}
        onChange={setActiveTab}
        items={[
          { id: "prepare", label: "1. Prompt, Documents & PDFs" },
          {
            id: "tracking",
            label: "2. Tracking & Interviews",
            count: app.interviews.length,
          },
          { id: "description", label: "3. Job Description" },
        ]}
      />

      {/* TAB 1: Prepare & PDFs */}
      {currentTab === "prepare" ? (
        <div className="space-y-6">
          {/* Step 1: Copy AI Prompt */}
          <Card>
            <CardHeader className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
              <div className="space-y-1">
                <CardTitle>Step 1 — Copy AI Prompt</CardTitle>
                <CardDescription>
                  Your prompt template with{" "}
                  <code className="rounded bg-surface-subtle px-1 py-0.5 font-mono text-xs">
                    [job_description]
                  </code>{" "}
                  already filled in. Paste this into ChatGPT or Claude to generate your CV YAML
                  &amp; Cover Letter text.
                </CardDescription>
              </div>
              <div className="flex flex-wrap items-center gap-2 shrink-0">
                <Button asChild variant="outline" size="sm">
                  <Link to="/applications/settings">
                    <Settings2 className="h-3.5 w-3.5" />
                    Edit template
                  </Link>
                </Button>
                <Button size="sm" onClick={() => void handleCopyPrompt()}>
                  {copiedPrompt ? <Check className="h-4 w-4" /> : <Copy className="h-4 w-4" />}
                  {copiedPrompt ? "Copied" : "Copy prompt"}
                </Button>
              </div>
            </CardHeader>
            <CardContent>
              {promptQuery.isLoading ? (
                <Skeleton className="h-32 w-full" />
              ) : (
                <pre className="max-h-60 overflow-auto rounded-lg border border-border/80 bg-surface-subtle/60 p-3.5 font-mono text-xs leading-relaxed whitespace-pre-wrap break-words">
                  {promptQuery.data?.rendered_prompt ?? ""}
                </pre>
              )}
            </CardContent>
          </Card>

          {/* Step 2: CV YAML & Cover Letter YAML + Ephemeral PDF Download */}
          <div className="grid gap-6 lg:grid-cols-2">
            {/* CV YAML */}
            <Card>
              <CardHeader>
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <CardTitle className="flex items-center gap-2">
                    <FileCode2 className="h-4 w-4 text-primary" />
                    CV YAML (RenderCV)
                  </CardTitle>
                  {app.cv_document?.last_generated_at ? (
                    <Badge variant="success" className="gap-1 text-[10px]">
                      <CheckCircle2 className="h-3 w-3" />
                      PDF downloaded {formatRelativeTime(app.cv_document.last_generated_at)}
                    </Badge>
                  ) : null}
                </div>
                <CardDescription>
                  Paste the <code className="font-mono text-xs">cv:</code> YAML from your AI
                  assistant. PDFs are generated ephemerally on click and never stored on the server.
                </CardDescription>
              </CardHeader>
              <CardContent className="space-y-3">
                <Textarea
                  aria-label="CV YAML"
                  rows={14}
                  value={cvYaml}
                  onChange={(e) => {
                    setCvYaml(e.target.value);
                    if (cvError) setCvError(null);
                  }}
                  placeholder={"cv:\n  name: Your Name\n  sections:\n    experience: ..."}
                  className="font-mono text-xs leading-relaxed"
                />
                {cvError ? (
                  <div
                    role="alert"
                    className="rounded-lg border border-status-danger-border bg-status-danger-bg p-3 font-mono text-xs text-status-danger whitespace-pre-wrap break-words"
                  >
                    {cvError}
                  </div>
                ) : null}
                <div className="flex flex-col gap-2 sm:flex-row sm:flex-wrap sm:items-center sm:justify-between">
                  <Button
                    variant="outline"
                    size="sm"
                    disabled={saveYaml.isPending}
                    onClick={() => void handleSaveYaml("cv")}
                  >
                    <Save className="h-3.5 w-3.5" />
                    Save CV YAML
                  </Button>
                  <Button
                    size="sm"
                    disabled={generatePdf.isPending}
                    onClick={() => void handleGeneratePdf("cv")}
                  >
                    <Download className="h-3.5 w-3.5" />
                    {generatePdf.isPending ? "Generating…" : "Generate & Download CV PDF"}
                  </Button>
                </div>
              </CardContent>
            </Card>

            {/* Cover Letter Text */}
            <Card>
              <CardHeader>
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <CardTitle className="flex items-center gap-2">
                    <FileText className="h-4 w-4 text-status-info" />
                    Cover Letter Text
                  </CardTitle>
                  {app.cover_letter_document?.last_generated_at ? (
                    <Badge variant="info" className="gap-1 text-[10px]">
                      <CheckCircle2 className="h-3 w-3" />
                      PDF downloaded{" "}
                      {formatRelativeTime(app.cover_letter_document.last_generated_at)}
                    </Badge>
                  ) : null}
                </div>
                <CardDescription>
                  Paste your plain-text cover letter (including header, body, and closing). FitPath
                  formats it into a standard A4 PDF on click.
                </CardDescription>
              </CardHeader>
              <CardContent className="space-y-3">
                <Textarea
                  aria-label="Cover Letter Text"
                  rows={14}
                  value={clYaml}
                  onChange={(e) => {
                    setClYaml(e.target.value);
                    if (clError) setClError(null);
                  }}
                  placeholder={
                    "Your Name\nyour.email@example.com · City, Country\n\nDear Hiring Team,\n\nI am writing to express my interest in the role...\n\nBest regards,\nYour Name"
                  }
                  className="text-sm leading-relaxed"
                />
                {clError ? (
                  <div
                    role="alert"
                    className="rounded-lg border border-status-danger-border bg-status-danger-bg p-3 font-mono text-xs text-status-danger whitespace-pre-wrap break-words"
                  >
                    {clError}
                  </div>
                ) : null}
                <div className="flex flex-col gap-2 sm:flex-row sm:flex-wrap sm:items-center sm:justify-between">
                  <Button
                    variant="outline"
                    size="sm"
                    disabled={saveYaml.isPending}
                    onClick={() => void handleSaveYaml("cover_letter")}
                  >
                    <Save className="h-3.5 w-3.5" />
                    Save Cover Letter
                  </Button>
                  <Button
                    size="sm"
                    disabled={generatePdf.isPending}
                    onClick={() => void handleGeneratePdf("cover_letter")}
                  >
                    <Download className="h-3.5 w-3.5" />
                    {generatePdf.isPending
                      ? "Generating…"
                      : "Generate & Download Cover Letter PDF"}
                  </Button>
                </div>
              </CardContent>
            </Card>
          </div>

          {/* Step 3: Submit & Confirm Applied */}
          <Card className="border-primary/35 bg-primary/5">
            <CardContent className="flex flex-col gap-3 p-4 sm:flex-row sm:items-center sm:justify-between sm:p-5">
              <div className="space-y-1">
                <p className="font-display font-semibold text-foreground">
                  Step 3 — Submit on the company portal &amp; confirm
                </p>
                <p className="text-xs leading-relaxed text-muted-foreground">
                  Upload your downloaded PDFs on the job portal, then click{" "}
                  <strong className="text-foreground">Mark as Applied</strong> to move this job into
                  your Applied pipeline.
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2 shrink-0">
                {app.job_url ? (
                  <Button asChild variant="outline" size="sm">
                    <a href={app.job_url} target="_blank" rel="noreferrer">
                      Open Application Page
                      <ExternalLink className="h-3.5 w-3.5" />
                    </a>
                  </Button>
                ) : null}
                {app.status === "preparing" ? (
                  <Button size="sm" onClick={handleMarkAppliedClick} disabled={updateApp.isPending}>
                    <Send className="h-3.5 w-3.5" />
                    I&apos;ve Applied — Move to Applied
                  </Button>
                ) : (
                  <Badge variant="success">Already tracked as {app.status.replace(/_/g, " ")}</Badge>
                )}
              </div>
            </CardContent>
          </Card>
        </div>
      ) : null}

      {/* TAB 2: Tracking, Interviews & Timeline */}
      {currentTab === "tracking" ? (
        <div className="grid gap-6 lg:grid-cols-3">
          <div className="space-y-6 lg:col-span-2 min-w-0">
            {/* Interviews & Assessments */}
            <Card>
              <CardHeader>
                <CardTitle className="flex items-center gap-2">
                  <CalendarPlus className="h-4 w-4 text-primary" />
                  Interviews &amp; Assessments
                </CardTitle>
                <CardDescription>
                  Track screenings, coding tests, technical rounds, and outcomes.
                </CardDescription>
              </CardHeader>
              <CardContent className="space-y-4">
                {app.interviews.length > 0 ? (
                  <div className="space-y-2.5">
                    {app.interviews.map((iv) => (
                      <div
                        key={iv.id}
                        className="rounded-lg border border-border/80 bg-surface-subtle/40 p-3.5 space-y-2 text-sm"
                      >
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="font-medium text-foreground">{iv.round_name}</span>
                            <Badge variant="outline" className="capitalize text-[10px]">
                              {iv.kind}
                            </Badge>
                          </div>
                          <div className="flex items-center gap-1.5">
                            <Select
                              compact
                              aria-label={`Outcome for ${iv.round_name}`}
                              value={iv.outcome}
                              onChange={(e) =>
                                void updateInterview.mutateAsync({
                                  applicationId: app.id,
                                  interviewId: iv.id,
                                  body: { outcome: e.target.value as InterviewOutcome },
                                })
                              }
                            >
                              <option value="pending">Pending</option>
                              <option value="passed">Passed</option>
                              <option value="failed">Failed</option>
                              <option value="cancelled">Cancelled</option>
                            </Select>
                            <Button
                              variant="ghost"
                              size="icon"
                              aria-label={`Delete ${iv.round_name}`}
                              onClick={() =>
                                void deleteInterview.mutateAsync({
                                  applicationId: app.id,
                                  interviewId: iv.id,
                                })
                              }
                            >
                              <Trash2 className="h-4 w-4 text-muted-foreground hover:text-destructive" />
                            </Button>
                          </div>
                        </div>
                        <div className="flex flex-wrap gap-x-3 gap-y-1 text-xs text-muted-foreground">
                          {iv.scheduled_at ? (
                            <span className="tabular-nums">
                              Scheduled: {formatAbsoluteTime(iv.scheduled_at)}
                            </span>
                          ) : null}
                          {iv.interviewer_name ? (
                            <span>Interviewer: {iv.interviewer_name}</span>
                          ) : null}
                          {iv.meeting_url ? (
                            <a
                              href={iv.meeting_url}
                              target="_blank"
                              rel="noreferrer"
                              className="font-medium text-primary hover:underline"
                            >
                              Meeting link
                            </a>
                          ) : null}
                        </div>
                        {iv.notes ? (
                          <p className="text-xs text-muted-foreground whitespace-pre-wrap break-words">
                            {iv.notes}
                          </p>
                        ) : null}
                      </div>
                    ))}
                  </div>
                ) : (
                  <p className="text-sm text-muted-foreground">No interview rounds recorded yet.</p>
                )}

                <form
                  onSubmit={(e) => void handleAddInterview(e)}
                  className="space-y-3 rounded-xl border border-dashed border-border bg-surface-subtle/30 p-3.5"
                >
                  <p className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                    Add interview / assessment round
                  </p>
                  <div className="grid gap-2.5 sm:grid-cols-3">
                    <Input
                      required
                      value={newInterview.round_name}
                      onChange={(e) =>
                        setNewInterview({ ...newInterview, round_name: e.target.value })
                      }
                      placeholder="Round name (e.g. System Design)"
                    />
                    <Select
                      aria-label="Interview round type"
                      value={newInterview.kind}
                      onChange={(e) =>
                        setNewInterview({ ...newInterview, kind: e.target.value as InterviewKind })
                      }
                      wrapperClassName="w-full"
                    >
                      <option value="screening">Screening</option>
                      <option value="assessment">Assessment</option>
                      <option value="technical">Technical</option>
                      <option value="hr">HR</option>
                      <option value="final">Final</option>
                      <option value="other">Other</option>
                    </Select>
                    <Input
                      type="datetime-local"
                      aria-label="Interview date and time"
                      value={newInterview.scheduled_at}
                      onChange={(e) =>
                        setNewInterview({ ...newInterview, scheduled_at: e.target.value })
                      }
                    />
                  </div>
                  <div className="grid gap-2.5 sm:grid-cols-2">
                    <Input
                      value={newInterview.interviewer_name}
                      onChange={(e) =>
                        setNewInterview({ ...newInterview, interviewer_name: e.target.value })
                      }
                      placeholder="Interviewer / recruiter name (optional)"
                    />
                    <Input
                      value={newInterview.meeting_url}
                      onChange={(e) =>
                        setNewInterview({ ...newInterview, meeting_url: e.target.value })
                      }
                      placeholder="Meeting / assessment link (optional)"
                    />
                  </div>
                  <Input
                    value={newInterview.notes}
                    onChange={(e) => setNewInterview({ ...newInterview, notes: e.target.value })}
                    placeholder="Prep notes or topics (optional)"
                  />
                  <div className="flex justify-end">
                    <Button type="submit" size="sm" disabled={createInterview.isPending}>
                      <Plus className="h-3.5 w-3.5" />
                      Add round
                    </Button>
                  </div>
                </form>
              </CardContent>
            </Card>

            {/* Recruiter, Compensation, Follow-up & Notes */}
            <Card>
              <CardHeader>
                <CardTitle>Details, Contacts &amp; Follow-up</CardTitle>
              </CardHeader>
              <CardContent>
                <form onSubmit={(e) => void handleSaveTracking(e)} className="space-y-4">
                  <div className="grid gap-3.5 sm:grid-cols-2">
                    <div className="space-y-1.5">
                      <Label htmlFor="rec-name">Recruiter name</Label>
                      <Input
                        id="rec-name"
                        value={trackingForm.recruiter_name}
                        onChange={(e) =>
                          setTrackingForm({ ...trackingForm, recruiter_name: e.target.value })
                        }
                      />
                    </div>
                    <div className="space-y-1.5">
                      <Label htmlFor="rec-email">Recruiter email</Label>
                      <Input
                        id="rec-email"
                        type="email"
                        value={trackingForm.recruiter_email}
                        onChange={(e) =>
                          setTrackingForm({ ...trackingForm, recruiter_email: e.target.value })
                        }
                      />
                    </div>
                    <div className="space-y-1.5 sm:col-span-2">
                      <Label htmlFor="rec-url">Recruiter profile URL</Label>
                      <Input
                        id="rec-url"
                        type="url"
                        placeholder="https://linkedin.com/in/..."
                        value={trackingForm.recruiter_url}
                        onChange={(e) =>
                          setTrackingForm({ ...trackingForm, recruiter_url: e.target.value })
                        }
                      />
                    </div>
                    <div className="space-y-1.5">
                      <Label htmlFor="sal-exp">Expected salary</Label>
                      <Input
                        id="sal-exp"
                        placeholder="e.g. €65k–€75k"
                        value={trackingForm.salary_expected}
                        onChange={(e) =>
                          setTrackingForm({ ...trackingForm, salary_expected: e.target.value })
                        }
                      />
                    </div>
                    <div className="space-y-1.5">
                      <Label htmlFor="sal-off">Offered salary</Label>
                      <Input
                        id="sal-off"
                        value={trackingForm.salary_offered}
                        onChange={(e) =>
                          setTrackingForm({ ...trackingForm, salary_offered: e.target.value })
                        }
                      />
                    </div>
                  </div>

                  <div className="space-y-1.5">
                    <Label htmlFor="follow-up">Next follow-up reminder</Label>
                    <Input
                      id="follow-up"
                      type="datetime-local"
                      value={trackingForm.next_follow_up_at}
                      onChange={(e) =>
                        setTrackingForm({ ...trackingForm, next_follow_up_at: e.target.value })
                      }
                    />
                  </div>

                  <div className="space-y-1.5">
                    <Label htmlFor="app-notes">Notes</Label>
                    <Textarea
                      id="app-notes"
                      rows={4}
                      value={trackingForm.notes}
                      onChange={(e) => setTrackingForm({ ...trackingForm, notes: e.target.value })}
                    />
                  </div>

                  <div className="flex justify-end">
                    <Button type="submit" size="sm" disabled={updateApp.isPending}>
                      <Save className="h-3.5 w-3.5" />
                      Save details
                    </Button>
                  </div>
                </form>
              </CardContent>
            </Card>
          </div>

          {/* Right: Activity Timeline */}
          <Card className="h-fit">
            <CardHeader>
              <CardTitle>Activity History</CardTitle>
              <CardDescription>Complete audit trail of status changes and notes.</CardDescription>
            </CardHeader>
            <CardContent className="space-y-4">
              <form onSubmit={(e) => void handleAddNote(e)} className="flex gap-2">
                <Input
                  value={noteInput}
                  onChange={(e) => setNoteInput(e.target.value)}
                  placeholder="Add a quick note…"
                  aria-label="Timeline note"
                />
                <Button type="submit" size="sm" disabled={addNote.isPending || !noteInput.trim()}>
                  Add
                </Button>
              </form>

              <ul className="relative space-y-3.5 border-l-2 border-border/80 pl-4">
                {app.events.map((ev) => (
                  <li key={ev.id} className="relative space-y-0.5 text-xs">
                    <span
                      aria-hidden="true"
                      className="absolute -left-[21px] top-1 h-2 w-2 rounded-full bg-primary"
                    />
                    <p className="font-medium text-foreground break-words">
                      {ev.message || ev.event_type.replace(/_/g, " ")}
                    </p>
                    <p
                      className="text-[11px] tabular-nums text-muted-foreground"
                      title={formatAbsoluteTime(ev.created_at)}
                    >
                      {formatRelativeTime(ev.created_at)}
                    </p>
                  </li>
                ))}
              </ul>
            </CardContent>
          </Card>
        </div>
      ) : null}

      {/* TAB 3: Job Description Snapshot */}
      {currentTab === "description" ? (
        <Card>
          <CardHeader>
            <CardTitle>Saved Job Description</CardTitle>
            <CardDescription>
              Snapshot captured when you started this application (used for [job_description]).
            </CardDescription>
          </CardHeader>
          <CardContent>
            {app.job_description ? (
              <div className="whitespace-pre-wrap break-words text-sm leading-relaxed text-foreground/90">
                {app.job_description}
              </div>
            ) : (
              <p className="text-sm text-muted-foreground">No job description saved.</p>
            )}
          </CardContent>
        </Card>
      ) : null}

      {/* Soft confirmation warning when marking Applied before downloading CV PDF */}
      <ConfirmDialog
        open={confirmMarkApplied}
        onOpenChange={setConfirmMarkApplied}
        title="Mark as Applied without generating a CV PDF?"
        description="You haven't downloaded a tailored CV PDF for this application yet. If you already applied (e.g. Quick Apply), you can still mark it as Applied."
        confirmLabel="Yes, mark as Applied"
        isPending={updateApp.isPending}
        onConfirm={() => {
          setConfirmMarkApplied(false);
          void handleStatusChange("applied");
        }}
      />

      <ConfirmDialog
        open={confirmDelete}
        onOpenChange={setConfirmDelete}
        title={`Delete application for ${app.job_title}?`}
        description="This permanently removes the application, saved YAML documents, interview rounds, and timeline history."
        confirmLabel="Delete application"
        destructive
        isPending={deleteApp.isPending}
        onConfirm={() => void handleDeleteApp()}
      />
    </div>
  );
}
