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
  Loader2,
  Plus,
  Save,
  Send,
  Settings2,
  Trash2,
} from "lucide-react";
import { useEffect, useRef, useState, type FormEvent } from "react";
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
  ApplicationInterview,
  ApplicationStatus,
  InterviewKind,
  InterviewOutcome,
} from "@/api/types";
import { FitpathyAvatar } from "@/components/brand/FitpathyAvatar";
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
import {
  copyTextToClipboard,
  formatAbsoluteTime,
  formatRelativeTime,
  isoToLocalDatetimeInput,
} from "@/lib/format";

type WorkspaceTab = "prepare" | "tracking" | "description";

interface TrackingFormState {
  recruiter_name: string;
  recruiter_email: string;
  recruiter_url: string;
  salary_expected: string;
  salary_offered: string;
  next_follow_up_at: string;
  notes: string;
}

const EMPTY_TRACKING_FORM: TrackingFormState = {
  recruiter_name: "",
  recruiter_email: "",
  recruiter_url: "",
  salary_expected: "",
  salary_offered: "",
  next_follow_up_at: "",
  notes: "",
};

export function ApplicationDetailPage() {
  const { applicationId } = useParams<{ applicationId: string }>();
  const navigate = useNavigate();

  const detailQuery = useApplicationDetailQuery(applicationId);
  const promptQuery = useApplicationPromptQuery(applicationId);

  const updateApp = useUpdateApplicationMutation();
  const deleteApp = useDeleteApplicationMutation();

  // Strictly isolated mutation instances per document so CV and Cover Letter
  // actions can NEVER interfere, disable each other, or trigger duplicate downloads.
  const saveCvYaml = useSaveDocumentYamlMutation();
  const saveCoverLetter = useSaveDocumentYamlMutation();
  const generateCvPdf = useGenerateDocumentPdfMutation();
  const generateCoverLetterPdf = useGenerateDocumentPdfMutation();

  const createInterview = useCreateInterviewMutation();
  const updateInterview = useUpdateInterviewMutation();
  const deleteInterview = useDeleteInterviewMutation();
  const addNote = useAddNoteMutation();

  // In-flight guards to prevent double-click duplicate requests per document
  const cvBusyRef = useRef(false);
  const clBusyRef = useRef(false);
  const copyTimerRef = useRef<number | null>(null);

  const [activeTab, setActiveTab] = useState<WorkspaceTab | null>(null);
  const [copiedPrompt, setCopiedPrompt] = useState(false);

  const [cvYaml, setCvYaml] = useState("");
  const [clYaml, setClYaml] = useState("");
  const [cvError, setCvError] = useState<string | null>(null);
  const [clError, setClError] = useState<string | null>(null);
  const [initializedAppId, setInitializedAppId] = useState<string | null>(null);

  const [trackingForm, setTrackingForm] = useState<TrackingFormState>(EMPTY_TRACKING_FORM);
  const [trackingDirty, setTrackingDirty] = useState(false);

  const [newInterview, setNewInterview] = useState({
    round_name: "",
    kind: "technical" as InterviewKind,
    scheduled_at: "",
    interviewer_name: "",
    meeting_url: "",
    notes: "",
  });
  const [updatingInterviewId, setUpdatingInterviewId] = useState<string | null>(null);
  const [deleteInterviewTarget, setDeleteInterviewTarget] = useState<ApplicationInterview | null>(
    null,
  );
  const [noteInput, setNoteInput] = useState("");
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [confirmMarkApplied, setConfirmMarkApplied] = useState(false);

  // Cleanly reset local editor state whenever navigating to a different application
  useEffect(() => {
    setActiveTab(null);
    setCvYaml("");
    setClYaml("");
    setCvError(null);
    setClError(null);
    setInitializedAppId(null);
    setTrackingForm(EMPTY_TRACKING_FORM);
    setTrackingDirty(false);
    setNoteInput("");
    setDeleteInterviewTarget(null);
    setConfirmDelete(false);
    setConfirmMarkApplied(false);
    cvBusyRef.current = false;
    clBusyRef.current = false;
  }, [applicationId]);

  useEffect(() => {
    return () => {
      if (copyTimerRef.current !== null) {
        window.clearTimeout(copyTimerRef.current);
      }
    };
  }, []);

  // Hydrate editors & tracking form once per application (never clobber unsaved edits on refetch)
  useEffect(() => {
    const app = detailQuery.data;
    if (!app) return;

    if (initializedAppId !== app.id) {
      setActiveTab(app.status === "preparing" ? "prepare" : "tracking");
      setCvYaml(app.cv_document?.yaml_content ?? "");
      setClYaml(app.cover_letter_document?.yaml_content ?? "");
      setTrackingForm({
        recruiter_name: app.recruiter_name ?? "",
        recruiter_email: app.recruiter_email ?? "",
        recruiter_url: app.recruiter_url ?? "",
        salary_expected: app.salary_expected ?? "",
        salary_offered: app.salary_offered ?? "",
        next_follow_up_at: isoToLocalDatetimeInput(app.next_follow_up_at),
        notes: app.notes ?? "",
      });
      setTrackingDirty(false);
      setInitializedAppId(app.id);
    }
  }, [detailQuery.data, initializedAppId]);

  if (detailQuery.isLoading) {
    return (
      <div className="space-y-4">
        <Skeleton className="h-12 w-72" />
        <Skeleton className="h-10 w-96" />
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
  const isCvDirty = initializedAppId === app.id && cvYaml !== (app.cv_document?.yaml_content ?? "");
  const isClDirty =
    initializedAppId === app.id && clYaml !== (app.cover_letter_document?.yaml_content ?? "");

  async function handleCopyPrompt() {
    const text = promptQuery.data?.rendered_prompt;
    if (!text) return;
    const copied = await copyTextToClipboard(text);
    if (!copied) {
      toast.error("Could not access clipboard. Select and copy the prompt manually.");
      return;
    }
    setCopiedPrompt(true);
    toast.success("Prompt copied — paste it into your AI assistant");
    if (copyTimerRef.current !== null) {
      window.clearTimeout(copyTimerRef.current);
    }
    copyTimerRef.current = window.setTimeout(() => setCopiedPrompt(false), 2000);
  }

  async function handleSaveCv() {
    if (cvBusyRef.current) return;
    if (!cvYaml.trim()) {
      toast.error("Paste your CV YAML first.");
      return;
    }
    setCvError(null);
    cvBusyRef.current = true;
    try {
      const saved = await saveCvYaml.mutateAsync({
        applicationId: app.id,
        docType: "cv",
        yamlContent: cvYaml,
      });
      setCvYaml(saved.yaml_content);
      toast.success(`Saved CV YAML (v${saved.version})`);
    } catch (err) {
      setCvError(toUiError(err).message);
      toast.error("CV YAML validation failed");
    } finally {
      cvBusyRef.current = false;
    }
  }

  async function handleSaveCoverLetter() {
    if (clBusyRef.current) return;
    if (!clYaml.trim()) {
      toast.error("Paste your Cover Letter text first.");
      return;
    }
    setClError(null);
    clBusyRef.current = true;
    try {
      const saved = await saveCoverLetter.mutateAsync({
        applicationId: app.id,
        docType: "cover_letter",
        yamlContent: clYaml,
      });
      setClYaml(saved.yaml_content);
      toast.success(`Saved Cover Letter (v${saved.version})`);
    } catch (err) {
      setClError(toUiError(err).message);
      toast.error("Cover letter validation failed");
    } finally {
      clBusyRef.current = false;
    }
  }

  async function handleDownloadCvPdf() {
    if (cvBusyRef.current) return;
    if (!cvYaml.trim()) {
      toast.error("Paste your CV YAML first.");
      return;
    }
    setCvError(null);
    cvBusyRef.current = true;
    try {
      const { blob, filename } = await generateCvPdf.mutateAsync({
        applicationId: app.id,
        docType: "cv",
        yamlContent: cvYaml,
        saveYaml: true,
      });
      triggerBlobDownload(blob, filename);
      toast.success(`Downloaded CV: ${filename}`);
    } catch (err) {
      setCvError(toUiError(err).message);
      toast.error("CV PDF generation failed — check error details below the editor");
    } finally {
      cvBusyRef.current = false;
    }
  }

  async function handleDownloadCoverLetterPdf() {
    if (clBusyRef.current) return;
    if (!clYaml.trim()) {
      toast.error("Paste your Cover Letter text first.");
      return;
    }
    setClError(null);
    clBusyRef.current = true;
    try {
      const { blob, filename } = await generateCoverLetterPdf.mutateAsync({
        applicationId: app.id,
        docType: "cover_letter",
        yamlContent: clYaml,
        saveYaml: true,
      });
      triggerBlobDownload(blob, filename);
      toast.success(`Downloaded Cover Letter: ${filename}`);
    } catch (err) {
      setClError(toUiError(err).message);
      toast.error("Cover Letter PDF generation failed — check error details below the editor");
    } finally {
      clBusyRef.current = false;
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
      const updated = await updateApp.mutateAsync({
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
      setTrackingForm({
        recruiter_name: updated.recruiter_name ?? "",
        recruiter_email: updated.recruiter_email ?? "",
        recruiter_url: updated.recruiter_url ?? "",
        salary_expected: updated.salary_expected ?? "",
        salary_offered: updated.salary_offered ?? "",
        next_follow_up_at: isoToLocalDatetimeInput(updated.next_follow_up_at),
        notes: updated.notes ?? "",
      });
      setTrackingDirty(false);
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

  async function handleUpdateInterviewOutcome(interview: ApplicationInterview, outcome: InterviewOutcome) {
    setUpdatingInterviewId(interview.id);
    try {
      await updateInterview.mutateAsync({
        applicationId: app.id,
        interviewId: interview.id,
        body: { outcome },
      });
      toast.success(`Updated "${interview.round_name}" outcome to ${outcome}`);
    } catch (err) {
      toast.error(toUiError(err).message);
    } finally {
      setUpdatingInterviewId(null);
    }
  }

  async function handleConfirmDeleteInterview() {
    if (!deleteInterviewTarget) return;
    const target = deleteInterviewTarget;
    try {
      await deleteInterview.mutateAsync({
        applicationId: app.id,
        interviewId: target.id,
      });
      setDeleteInterviewTarget(null);
      toast.success(`Removed interview round "${target.round_name}"`);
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

  function updateTrackingField<K extends keyof TrackingFormState>(
    key: K,
    value: TrackingFormState[K],
  ) {
    setTrackingForm((prev) => ({ ...prev, [key]: value }));
    setTrackingDirty(true);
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
            <Link to={`/jobs/${app.job_id}`} className="font-medium text-primary hover:underline">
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

      {/* TAB 1: Prepare & Independent Ephemeral PDF Studio */}
      {currentTab === "prepare" ? (
        <div className="space-y-6">
          {/* Step 1: Copy AI Prompt */}
          <Card className="border-agent-border/60">
            <CardHeader className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
              <div className="flex items-start gap-3">
                <FitpathyAvatar size="sm" state="active" className="mt-0.5" />
                <div className="space-y-1">
                  <CardTitle>Step 1 — Copy AI Prompt</CardTitle>
                  <CardDescription>
                    Your prompt template with{" "}
                    <code className="rounded bg-surface-subtle px-1.5 py-0.5 font-mono text-xs text-foreground">
                      [job_description]
                    </code>{" "}
                    already filled in. Paste this into ChatGPT or Claude to generate your CV YAML
                    &amp; Cover Letter text.
                  </CardDescription>
                </div>
              </div>
              <div className="flex flex-wrap items-center gap-2 shrink-0">
                <Button asChild variant="outline" size="sm">
                  <Link to="/applications/settings">
                    <Settings2 className="h-3.5 w-3.5" />
                    Edit template
                  </Link>
                </Button>
                <Button
                  size="sm"
                  disabled={promptQuery.isLoading || !promptQuery.data?.rendered_prompt}
                  onClick={() => void handleCopyPrompt()}
                >
                  {copiedPrompt ? <Check className="h-4 w-4" /> : <Copy className="h-4 w-4" />}
                  {copiedPrompt ? "Copied" : "Copy prompt"}
                </Button>
              </div>
            </CardHeader>
            <CardContent>
              {promptQuery.isLoading ? (
                <Skeleton className="h-32 w-full" />
              ) : promptQuery.isError ? (
                <p className="text-sm text-status-danger">
                  Could not render prompt template. Check your Application Settings.
                </p>
              ) : (
                <pre className="max-h-60 overflow-auto rounded-xl border border-border/80 bg-surface-subtle/60 p-3.5 font-mono text-xs leading-relaxed whitespace-pre-wrap break-words">
                  {promptQuery.data?.rendered_prompt ?? ""}
                </pre>
              )}
            </CardContent>
          </Card>

          {/* Step 2: Strictly Independent CV YAML & Cover Letter Editors */}
          <div className="grid gap-6 lg:grid-cols-2">
            {/* CV YAML Card */}
            <Card className="flex flex-col">
              <CardHeader>
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <CardTitle className="flex items-center gap-2">
                    <FileCode2 className="h-4 w-4 text-primary" />
                    CV YAML (RenderCV)
                  </CardTitle>
                  <div className="flex flex-wrap items-center gap-1.5">
                    {isCvDirty ? (
                      <Badge variant="warning" className="text-[10px]">
                        Unsaved
                      </Badge>
                    ) : null}
                    {app.cv_document?.last_generated_at ? (
                      <Badge variant="success" className="gap-1 text-[10px]">
                        <CheckCircle2 className="h-3 w-3" />
                        PDF {formatRelativeTime(app.cv_document.last_generated_at)}
                      </Badge>
                    ) : null}
                  </div>
                </div>
                <CardDescription>
                  Paste the <code className="font-mono text-xs text-foreground">cv:</code> YAML
                  from your AI assistant. Compiles only your CV PDF ephemerally on click.
                </CardDescription>
              </CardHeader>
              <CardContent className="flex flex-1 flex-col space-y-3">
                <Textarea
                  aria-label="CV YAML"
                  rows={14}
                  value={cvYaml}
                  onChange={(e) => {
                    setCvYaml(e.target.value);
                    if (cvError) setCvError(null);
                  }}
                  placeholder={"cv:\n  name: Your Name\n  sections:\n    experience: ..."}
                  className="flex-1 font-mono text-xs leading-relaxed"
                />
                {cvError ? (
                  <div
                    role="alert"
                    className="rounded-xl border border-status-danger-border bg-status-danger-bg p-3 font-mono text-xs text-status-danger whitespace-pre-wrap break-words"
                  >
                    {cvError}
                  </div>
                ) : null}
                <div className="flex flex-col gap-2 pt-1 sm:flex-row sm:flex-wrap sm:items-center sm:justify-between">
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    disabled={saveCvYaml.isPending || generateCvPdf.isPending}
                    onClick={() => void handleSaveCv()}
                  >
                    {saveCvYaml.isPending ? (
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    ) : (
                      <Save className="h-3.5 w-3.5" />
                    )}
                    {saveCvYaml.isPending ? "Saving CV…" : "Save CV YAML"}
                  </Button>
                  <Button
                    type="button"
                    size="sm"
                    disabled={generateCvPdf.isPending || saveCvYaml.isPending}
                    onClick={() => void handleDownloadCvPdf()}
                  >
                    {generateCvPdf.isPending ? (
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    ) : (
                      <Download className="h-3.5 w-3.5" />
                    )}
                    {generateCvPdf.isPending ? "Generating CV…" : "Generate & Download CV PDF"}
                  </Button>
                </div>
              </CardContent>
            </Card>

            {/* Cover Letter Text Card */}
            <Card className="flex flex-col">
              <CardHeader>
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <CardTitle className="flex items-center gap-2">
                    <FileText className="h-4 w-4 text-status-info" />
                    Cover Letter Text
                  </CardTitle>
                  <div className="flex flex-wrap items-center gap-1.5">
                    {isClDirty ? (
                      <Badge variant="warning" className="text-[10px]">
                        Unsaved
                      </Badge>
                    ) : null}
                    {app.cover_letter_document?.last_generated_at ? (
                      <Badge variant="info" className="gap-1 text-[10px]">
                        <CheckCircle2 className="h-3 w-3" />
                        PDF {formatRelativeTime(app.cover_letter_document.last_generated_at)}
                      </Badge>
                    ) : null}
                  </div>
                </div>
                <CardDescription>
                  Paste your plain-text cover letter (header, body, closing). Compiles only your
                  Cover Letter PDF ephemerally on click.
                </CardDescription>
              </CardHeader>
              <CardContent className="flex flex-1 flex-col space-y-3">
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
                  className="flex-1 text-sm leading-relaxed"
                />
                {clError ? (
                  <div
                    role="alert"
                    className="rounded-xl border border-status-danger-border bg-status-danger-bg p-3 font-mono text-xs text-status-danger whitespace-pre-wrap break-words"
                  >
                    {clError}
                  </div>
                ) : null}
                <div className="flex flex-col gap-2 pt-1 sm:flex-row sm:flex-wrap sm:items-center sm:justify-between">
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    disabled={saveCoverLetter.isPending || generateCoverLetterPdf.isPending}
                    onClick={() => void handleSaveCoverLetter()}
                  >
                    {saveCoverLetter.isPending ? (
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    ) : (
                      <Save className="h-3.5 w-3.5" />
                    )}
                    {saveCoverLetter.isPending ? "Saving…" : "Save Cover Letter"}
                  </Button>
                  <Button
                    type="button"
                    size="sm"
                    disabled={generateCoverLetterPdf.isPending || saveCoverLetter.isPending}
                    onClick={() => void handleDownloadCoverLetterPdf()}
                  >
                    {generateCoverLetterPdf.isPending ? (
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    ) : (
                      <Download className="h-3.5 w-3.5" />
                    )}
                    {generateCoverLetterPdf.isPending
                      ? "Generating Letter…"
                      : "Generate & Download Cover Letter PDF"}
                  </Button>
                </div>
              </CardContent>
            </Card>
          </div>

          {/* Step 3: Submit & Confirm Applied */}
          <Card className="border-primary/35 bg-primary/[0.06]">
            <CardContent className="flex flex-col gap-3 p-4 sm:flex-row sm:items-center sm:justify-between sm:p-5">
              <div className="space-y-1">
                <p className="font-display font-bold text-foreground">
                  Step 3 — Submit on the company portal &amp; confirm
                </p>
                <p className="text-xs leading-relaxed text-muted-foreground">
                  Upload your downloaded PDFs on the job portal, then click{" "}
                  <strong className="text-foreground">Mark as Applied</strong> to move this role
                  into your Applied pipeline.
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
                    {app.interviews.map((iv) => {
                      const isRowBusy = updatingInterviewId === iv.id;
                      return (
                        <div
                          key={iv.id}
                          className="rounded-xl border border-border/80 bg-surface-subtle/40 p-3.5 space-y-2 text-sm"
                        >
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <div className="flex flex-wrap items-center gap-2">
                              <span className="font-semibold text-foreground">{iv.round_name}</span>
                              <Badge variant="outline" className="capitalize text-[10px]">
                                {iv.kind}
                              </Badge>
                            </div>
                            <div className="flex items-center gap-1.5">
                              <Select
                                compact
                                aria-label={`Outcome for ${iv.round_name}`}
                                value={iv.outcome}
                                disabled={isRowBusy}
                                onChange={(e) =>
                                  void handleUpdateInterviewOutcome(
                                    iv,
                                    e.target.value as InterviewOutcome,
                                  )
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
                                disabled={deleteInterview.isPending}
                                onClick={() => setDeleteInterviewTarget(iv)}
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
                      );
                    })}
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
                      {createInterview.isPending ? "Adding…" : "Add round"}
                    </Button>
                  </div>
                </form>
              </CardContent>
            </Card>

            {/* Recruiter, Compensation, Follow-up & Notes */}
            <Card>
              <CardHeader className="flex flex-row items-center justify-between gap-2">
                <CardTitle>Details, Contacts &amp; Follow-up</CardTitle>
                {trackingDirty ? <Badge variant="warning">Unsaved changes</Badge> : null}
              </CardHeader>
              <CardContent>
                <form onSubmit={(e) => void handleSaveTracking(e)} className="space-y-4">
                  <div className="grid gap-3.5 sm:grid-cols-2">
                    <div className="space-y-1.5">
                      <Label htmlFor="rec-name">Recruiter name</Label>
                      <Input
                        id="rec-name"
                        value={trackingForm.recruiter_name}
                        onChange={(e) => updateTrackingField("recruiter_name", e.target.value)}
                      />
                    </div>
                    <div className="space-y-1.5">
                      <Label htmlFor="rec-email">Recruiter email</Label>
                      <Input
                        id="rec-email"
                        type="email"
                        value={trackingForm.recruiter_email}
                        onChange={(e) => updateTrackingField("recruiter_email", e.target.value)}
                      />
                    </div>
                    <div className="space-y-1.5 sm:col-span-2">
                      <Label htmlFor="rec-url">Recruiter profile URL</Label>
                      <Input
                        id="rec-url"
                        type="url"
                        placeholder="https://linkedin.com/in/..."
                        value={trackingForm.recruiter_url}
                        onChange={(e) => updateTrackingField("recruiter_url", e.target.value)}
                      />
                    </div>
                    <div className="space-y-1.5">
                      <Label htmlFor="sal-exp">Expected salary</Label>
                      <Input
                        id="sal-exp"
                        placeholder="e.g. €65k–€75k"
                        value={trackingForm.salary_expected}
                        onChange={(e) => updateTrackingField("salary_expected", e.target.value)}
                      />
                    </div>
                    <div className="space-y-1.5">
                      <Label htmlFor="sal-off">Offered salary</Label>
                      <Input
                        id="sal-off"
                        value={trackingForm.salary_offered}
                        onChange={(e) => updateTrackingField("salary_offered", e.target.value)}
                      />
                    </div>
                  </div>

                  <div className="space-y-1.5">
                    <Label htmlFor="follow-up">Next follow-up reminder</Label>
                    <Input
                      id="follow-up"
                      type="datetime-local"
                      value={trackingForm.next_follow_up_at}
                      onChange={(e) => updateTrackingField("next_follow_up_at", e.target.value)}
                    />
                  </div>

                  <div className="space-y-1.5">
                    <Label htmlFor="app-notes">Notes</Label>
                    <Textarea
                      id="app-notes"
                      rows={4}
                      value={trackingForm.notes}
                      onChange={(e) => updateTrackingField("notes", e.target.value)}
                    />
                  </div>

                  <div className="flex justify-end">
                    <Button type="submit" size="sm" disabled={updateApp.isPending || !trackingDirty}>
                      <Save className="h-3.5 w-3.5" />
                      {updateApp.isPending ? "Saving…" : "Save details"}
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
        open={Boolean(deleteInterviewTarget)}
        onOpenChange={(open) => {
          if (!open) setDeleteInterviewTarget(null);
        }}
        title={`Remove "${deleteInterviewTarget?.round_name ?? "interview"}"?`}
        description="This permanently removes this interview round from the application."
        confirmLabel="Remove round"
        destructive
        isPending={deleteInterview.isPending}
        onConfirm={() => void handleConfirmDeleteInterview()}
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
