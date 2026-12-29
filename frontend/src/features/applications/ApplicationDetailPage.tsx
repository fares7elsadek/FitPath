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
import { useEffect, useRef, useState, type FormEvent, type MouseEvent } from "react";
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
  formatCompactRelativeTime,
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

  const updateStatus = useUpdateApplicationMutation();
  const updateTracking = useUpdateApplicationMutation();
  const deleteApp = useDeleteApplicationMutation();

  const saveCvYaml = useSaveDocumentYamlMutation();
  const saveCoverLetter = useSaveDocumentYamlMutation();
  const generateCvPdf = useGenerateDocumentPdfMutation();
  const generateCoverLetterPdf = useGenerateDocumentPdfMutation();

  const createInterview = useCreateInterviewMutation();
  const updateInterview = useUpdateInterviewMutation();
  const deleteInterview = useDeleteInterviewMutation();
  const addNote = useAddNoteMutation();

  const cvBusyRef = useRef(false);
  const clBusyRef = useRef(false);
  const activeAppIdRef = useRef(applicationId);
  const copyTimerRef = useRef<number | null>(null);

  const [activeTab, setActiveTab] = useState<WorkspaceTab | null>(null);
  const [copiedPrompt, setCopiedPrompt] = useState(false);

  const [cvYaml, setCvYaml] = useState("");
  const [clYaml, setClYaml] = useState("");
  const [cvSavedBaseline, setCvSavedBaseline] = useState("");
  const [clSavedBaseline, setClSavedBaseline] = useState("");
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
  const [updatingInterviewIds, setUpdatingInterviewIds] = useState<Set<string>>(() => new Set());
  const [deleteInterviewTarget, setDeleteInterviewTarget] = useState<ApplicationInterview | null>(
    null,
  );
  const [noteInput, setNoteInput] = useState("");
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [confirmMarkApplied, setConfirmMarkApplied] = useState(false);

  useEffect(() => {
    activeAppIdRef.current = applicationId;
    setActiveTab(null);
    setCvYaml("");
    setClYaml("");
    setCvSavedBaseline("");
    setClSavedBaseline("");
    setCvError(null);
    setClError(null);
    setInitializedAppId(null);
    setTrackingForm(EMPTY_TRACKING_FORM);
    setTrackingDirty(false);
    setUpdatingInterviewIds(new Set());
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

  useEffect(() => {
    const app = detailQuery.data;
    if (!app) return;

    const serverCv = app.cv_document?.yaml_content ?? "";
    const serverCl = app.cover_letter_document?.yaml_content ?? "";

    if (initializedAppId !== app.id) {
      setActiveTab(app.status === "preparing" ? "prepare" : "tracking");
      setCvYaml(serverCv);
      setClYaml(serverCl);
      setCvSavedBaseline(serverCv);
      setClSavedBaseline(serverCl);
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
      return;
    }

    if (cvYaml === cvSavedBaseline && serverCv !== cvSavedBaseline) {
      setCvYaml(serverCv);
      setCvSavedBaseline(serverCv);
    }
    if (clYaml === clSavedBaseline && serverCl !== clSavedBaseline) {
      setClYaml(serverCl);
      setClSavedBaseline(serverCl);
    }
    if (!trackingDirty) {
      setTrackingForm({
        recruiter_name: app.recruiter_name ?? "",
        recruiter_email: app.recruiter_email ?? "",
        recruiter_url: app.recruiter_url ?? "",
        salary_expected: app.salary_expected ?? "",
        salary_offered: app.salary_offered ?? "",
        next_follow_up_at: isoToLocalDatetimeInput(app.next_follow_up_at),
        notes: app.notes ?? "",
      });
    }
  }, [
    detailQuery.data,
    initializedAppId,
    cvYaml,
    cvSavedBaseline,
    clYaml,
    clSavedBaseline,
    trackingDirty,
  ]);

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
        icon={<AlertCircle className="h-4 w-4" strokeWidth={1.5} />}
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
  const currentTab: WorkspaceTab =
    activeTab ?? (app.status === "preparing" ? "prepare" : "tracking");
  const isCvDirty = initializedAppId === app.id && cvYaml !== cvSavedBaseline;
  const isClDirty = initializedAppId === app.id && clYaml !== clSavedBaseline;
  const cvLineCount = cvYaml.trim() ? cvYaml.split("\n").length : 0;
  const clLineCount = clYaml.trim() ? clYaml.split("\n").length : 0;

  async function handleCopyPrompt() {
    const text = promptQuery.data?.rendered_prompt;
    if (!text) return;
    const copied = await copyTextToClipboard(text);
    if (!copied) {
      toast.error("Could not access clipboard. Select and copy the prompt manually.");
      return;
    }
    setCopiedPrompt(true);
    toast.success("Prompt copied");
    if (copyTimerRef.current !== null) {
      window.clearTimeout(copyTimerRef.current);
    }
    copyTimerRef.current = window.setTimeout(() => setCopiedPrompt(false), 2000);
  }

  async function handleSaveCv(event?: MouseEvent<HTMLButtonElement>) {
    event?.stopPropagation();
    if (cvBusyRef.current) return;
    if (!cvYaml.trim()) {
      toast.error("Paste your CV YAML first");
      return;
    }
    const targetAppId = app.id;
    setCvError(null);
    cvBusyRef.current = true;
    try {
      const saved = await saveCvYaml.mutateAsync({
        applicationId: targetAppId,
        docType: "cv",
        yamlContent: cvYaml,
      });
      if (activeAppIdRef.current === targetAppId) {
        setCvYaml(saved.yaml_content);
        setCvSavedBaseline(saved.yaml_content);
      }
      toast.success(`Saved CV YAML (v${saved.version})`);
    } catch (err) {
      if (activeAppIdRef.current === targetAppId) {
        setCvError(toUiError(err).message);
      }
      toast.error("CV YAML validation failed");
    } finally {
      cvBusyRef.current = false;
    }
  }

  async function handleSaveCoverLetter(event?: MouseEvent<HTMLButtonElement>) {
    event?.stopPropagation();
    if (clBusyRef.current) return;
    if (!clYaml.trim()) {
      toast.error("Paste your Cover Letter text first");
      return;
    }
    const targetAppId = app.id;
    setClError(null);
    clBusyRef.current = true;
    try {
      const saved = await saveCoverLetter.mutateAsync({
        applicationId: targetAppId,
        docType: "cover_letter",
        yamlContent: clYaml,
      });
      if (activeAppIdRef.current === targetAppId) {
        setClYaml(saved.yaml_content);
        setClSavedBaseline(saved.yaml_content);
      }
      toast.success(`Saved Cover Letter (v${saved.version})`);
    } catch (err) {
      if (activeAppIdRef.current === targetAppId) {
        setClError(toUiError(err).message);
      }
      toast.error("Cover letter validation failed");
    } finally {
      clBusyRef.current = false;
    }
  }

  async function handleDownloadCvPdf(event?: MouseEvent<HTMLButtonElement>) {
    event?.stopPropagation();
    if (cvBusyRef.current) return;
    if (!cvYaml.trim()) {
      toast.error("Paste your CV YAML first");
      return;
    }
    const targetAppId = app.id;
    const contentSnapshot = cvYaml;
    setCvError(null);
    cvBusyRef.current = true;
    try {
      const { blob, filename } = await generateCvPdf.mutateAsync({
        applicationId: targetAppId,
        docType: "cv",
        yamlContent: contentSnapshot,
        saveYaml: true,
      });
      triggerBlobDownload(blob, filename);
      if (activeAppIdRef.current === targetAppId) {
        setCvSavedBaseline(contentSnapshot);
      }
      toast.success(`Downloaded CV: ${filename}`);
    } catch (err) {
      if (activeAppIdRef.current === targetAppId) {
        setCvError(toUiError(err).message);
      }
      toast.error("CV PDF generation failed — check error details below the editor");
    } finally {
      cvBusyRef.current = false;
    }
  }

  async function handleDownloadCoverLetterPdf(event?: MouseEvent<HTMLButtonElement>) {
    event?.stopPropagation();
    if (clBusyRef.current) return;
    if (!clYaml.trim()) {
      toast.error("Paste your Cover Letter text first");
      return;
    }
    const targetAppId = app.id;
    const contentSnapshot = clYaml;
    setClError(null);
    clBusyRef.current = true;
    try {
      const { blob, filename } = await generateCoverLetterPdf.mutateAsync({
        applicationId: targetAppId,
        docType: "cover_letter",
        yamlContent: contentSnapshot,
        saveYaml: true,
      });
      triggerBlobDownload(blob, filename);
      if (activeAppIdRef.current === targetAppId) {
        setClSavedBaseline(contentSnapshot);
      }
      toast.success(`Downloaded Cover Letter: ${filename}`);
    } catch (err) {
      if (activeAppIdRef.current === targetAppId) {
        setClError(toUiError(err).message);
      }
      toast.error("Cover Letter PDF generation failed — check error details below the editor");
    } finally {
      clBusyRef.current = false;
    }
  }

  async function handleStatusChange(nextStatus: ApplicationStatus): Promise<boolean> {
    if (updateStatus.isPending) return false;
    const targetAppId = app.id;
    try {
      await updateStatus.mutateAsync({
        applicationId: targetAppId,
        body: { status: nextStatus },
      });
      toast.success(`Status updated to ${nextStatus.replace(/_/g, " ")}`);
      if (activeAppIdRef.current === targetAppId && nextStatus === "applied") {
        setActiveTab("tracking");
      }
      return true;
    } catch (err) {
      toast.error(toUiError(err).message);
      return false;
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
    if (updateTracking.isPending || !trackingDirty) return;
    const targetAppId = app.id;
    try {
      const updated = await updateTracking.mutateAsync({
        applicationId: targetAppId,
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
      if (activeAppIdRef.current === targetAppId) {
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
      }
      toast.success("Tracking details saved");
    } catch (err) {
      toast.error(toUiError(err).message);
    }
  }

  async function handleAddInterview(event: FormEvent) {
    event.preventDefault();
    if (createInterview.isPending || !newInterview.round_name.trim()) return;
    const targetAppId = app.id;
    try {
      await createInterview.mutateAsync({
        applicationId: targetAppId,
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
      if (activeAppIdRef.current === targetAppId) {
        setNewInterview({
          round_name: "",
          kind: "technical",
          scheduled_at: "",
          interviewer_name: "",
          meeting_url: "",
          notes: "",
        });
      }
      toast.success("Interview round added");
    } catch (err) {
      toast.error(toUiError(err).message);
    }
  }

  async function handleUpdateInterviewOutcome(
    interview: ApplicationInterview,
    outcome: InterviewOutcome,
  ) {
    if (updatingInterviewIds.has(interview.id)) return;
    const targetAppId = app.id;
    setUpdatingInterviewIds((prev) => new Set(prev).add(interview.id));
    try {
      await updateInterview.mutateAsync({
        applicationId: targetAppId,
        interviewId: interview.id,
        body: { outcome },
      });
      toast.success(`Updated "${interview.round_name}" outcome to ${outcome}`);
    } catch (err) {
      toast.error(toUiError(err).message);
    } finally {
      if (activeAppIdRef.current === targetAppId) {
        setUpdatingInterviewIds((prev) => {
          const next = new Set(prev);
          next.delete(interview.id);
          return next;
        });
      }
    }
  }

  async function handleConfirmDeleteInterview() {
    if (!deleteInterviewTarget || deleteInterview.isPending) return;
    const target = deleteInterviewTarget;
    const targetAppId = app.id;
    try {
      await deleteInterview.mutateAsync({
        applicationId: targetAppId,
        interviewId: target.id,
      });
      if (activeAppIdRef.current === targetAppId) {
        setDeleteInterviewTarget(null);
      }
      toast.success(`Removed interview round "${target.round_name}"`);
    } catch (err) {
      toast.error(toUiError(err).message);
    }
  }

  async function handleAddNote(event: FormEvent) {
    event.preventDefault();
    if (addNote.isPending || !noteInput.trim()) return;
    const targetAppId = app.id;
    try {
      await addNote.mutateAsync({ applicationId: targetAppId, message: noteInput.trim() });
      if (activeAppIdRef.current === targetAppId) {
        setNoteInput("");
      }
      toast.success("Timeline note added");
    } catch (err) {
      toast.error(toUiError(err).message);
    }
  }

  async function handleDeleteApp() {
    if (deleteApp.isPending) return;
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
    app.applied_at ? `Applied ${formatCompactRelativeTime(app.applied_at)}` : null,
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
            <Link to={`/jobs/${app.job_id}`} className="font-medium text-brand hover:underline">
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
              disabled={updateStatus.isPending}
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
                  <ExternalLink className="h-3.5 w-3.5" strokeWidth={1.5} />
                </a>
              </Button>
            ) : null}

            {app.status === "preparing" ? (
              <Button
                variant="brand"
                size="sm"
                onClick={handleMarkAppliedClick}
                disabled={updateStatus.isPending}
              >
                <Send className="h-3.5 w-3.5" strokeWidth={1.5} />
                Mark as Applied
              </Button>
            ) : null}

            <Button
              variant="ghost"
              size="icon"
              aria-label="Delete application"
              onClick={() => setConfirmDelete(true)}
            >
              <Trash2
                className="h-4 w-4 text-muted-foreground hover:text-destructive"
                strokeWidth={1.5}
              />
            </Button>
          </>
        }
      />

      {/* Workspace Tabs */}
      <SegmentedTabs<WorkspaceTab>
        variant="pill"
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

      {/* TAB 1: Prepare & Strictly Independent PDF Studio */}
      {currentTab === "prepare" ? (
        <div className="space-y-6">
          {/* Step 1: Copy AI Prompt */}
          <Card>
            <CardHeader className="flex flex-col gap-3 border-b border-border pb-4 sm:flex-row sm:items-start sm:justify-between">
              <div className="flex items-start gap-3">
                <span className="mt-0.5 inline-flex h-6 min-w-6 items-center justify-center rounded-[6px] border border-brand-border bg-brand-subtle px-1.5 font-mono text-xs font-medium text-brand">
                  01
                </span>
                <div className="space-y-1">
                  <CardTitle>Step 1 — Copy AI Prompt</CardTitle>
                  <CardDescription>
                    Template with{" "}
                    <code className="rounded bg-surface-subtle px-1.5 py-0.5 font-mono text-xs text-foreground">
                      [job_description]
                    </code>{" "}
                    pre-filled. Paste into your AI assistant to draft CV YAML and cover letter
                    text.
                  </CardDescription>
                </div>
              </div>
              <div className="flex flex-wrap items-center gap-2 shrink-0">
                <Button asChild variant="outline" size="sm">
                  <Link to="/applications/settings">
                    <Settings2 className="h-3.5 w-3.5" strokeWidth={1.5} />
                    Edit template
                  </Link>
                </Button>
                <Button
                  size="sm"
                  disabled={promptQuery.isLoading || !promptQuery.data?.rendered_prompt}
                  onClick={() => void handleCopyPrompt()}
                >
                  {copiedPrompt ? (
                    <Check className="h-4 w-4" strokeWidth={1.5} />
                  ) : (
                    <Copy className="h-4 w-4" strokeWidth={1.5} />
                  )}
                  {copiedPrompt ? "Copied" : "Copy prompt"}
                </Button>
              </div>
            </CardHeader>
            <CardContent className="pt-4">
              {promptQuery.isLoading ? (
                <Skeleton className="h-32 w-full" />
              ) : promptQuery.isError ? (
                <p className="text-sm text-status-danger">
                  Could not render prompt template. Check your Application Settings.
                </p>
              ) : (
                <pre className="board-scroll max-h-60 overflow-auto rounded-[10px] border border-border bg-surface-subtle/50 p-3.5 font-mono text-xs leading-5 whitespace-pre-wrap break-words text-foreground-secondary">
                  {promptQuery.data?.rendered_prompt ?? ""}
                </pre>
              )}
            </CardContent>
          </Card>

          {/* Step 2: Independent CV YAML & Cover Letter Editors */}
          <div className="grid gap-6 lg:grid-cols-2">
            {/* CV YAML Card */}
            <Card className="flex flex-col overflow-hidden">
              <CardHeader className="border-b border-border bg-surface-subtle/30 pb-3.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <CardTitle className="flex items-center gap-2">
                    <FileCode2 className="h-4 w-4 text-brand" strokeWidth={1.5} />
                    CV YAML (RenderCV)
                  </CardTitle>
                  <div className="flex flex-wrap items-center gap-1.5">
                    {isCvDirty ? <Badge variant="warning">Unsaved</Badge> : null}
                    {app.cv_document?.last_generated_at ? (
                      <Badge
                        variant="success"
                        className="gap-1 font-mono tabular-nums"
                        title={formatAbsoluteTime(app.cv_document.last_generated_at)}
                      >
                        <CheckCircle2 className="h-3 w-3" strokeWidth={1.5} />
                        PDF {formatCompactRelativeTime(app.cv_document.last_generated_at)}
                      </Badge>
                    ) : null}
                  </div>
                </div>
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <CardDescription>
                    Paste <code className="font-mono text-xs text-foreground">cv:</code> YAML —
                    compiles only your CV PDF
                  </CardDescription>
                  <span className="font-mono text-[11px] tabular-nums text-muted-foreground">
                    {cvLineCount} {cvLineCount === 1 ? "line" : "lines"}
                    {app.cv_document?.version ? ` · v${app.cv_document.version}` : ""}
                  </span>
                </div>
              </CardHeader>
              <CardContent className="flex flex-1 flex-col space-y-3 pt-4">
                <Textarea
                  aria-label="CV YAML"
                  rows={14}
                  value={cvYaml}
                  onChange={(e) => {
                    setCvYaml(e.target.value);
                    if (cvError) setCvError(null);
                  }}
                  placeholder={"cv:\n  name: Your Name\n  sections:\n    experience: ..."}
                  className="flex-1 font-mono text-xs leading-5"
                />
                {cvError ? (
                  <div
                    role="alert"
                    className="rounded-[8px] border border-status-danger-border bg-status-danger-bg p-3 font-mono text-xs text-status-danger whitespace-pre-wrap break-words"
                  >
                    {cvError}
                  </div>
                ) : null}
                <div className="flex flex-col gap-2 border-t border-border pt-3 sm:flex-row sm:flex-wrap sm:items-center sm:justify-between">
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    disabled={saveCvYaml.isPending || generateCvPdf.isPending}
                    onClick={(e) => void handleSaveCv(e)}
                  >
                    {saveCvYaml.isPending ? (
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    ) : (
                      <Save className="h-3.5 w-3.5" strokeWidth={1.5} />
                    )}
                    {saveCvYaml.isPending ? "Saving CV…" : "Save CV YAML"}
                  </Button>
                  <Button
                    type="button"
                    size="sm"
                    disabled={generateCvPdf.isPending || saveCvYaml.isPending}
                    onClick={(e) => void handleDownloadCvPdf(e)}
                  >
                    {generateCvPdf.isPending ? (
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    ) : (
                      <Download className="h-3.5 w-3.5" strokeWidth={1.5} />
                    )}
                    {generateCvPdf.isPending ? "Generating CV…" : "Generate & Download CV PDF"}
                  </Button>
                </div>
              </CardContent>
            </Card>

            {/* Cover Letter Text Card */}
            <Card className="flex flex-col overflow-hidden">
              <CardHeader className="border-b border-border bg-surface-subtle/30 pb-3.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <CardTitle className="flex items-center gap-2">
                    <FileText className="h-4 w-4 text-brand" strokeWidth={1.5} />
                    Cover Letter Text
                  </CardTitle>
                  <div className="flex flex-wrap items-center gap-1.5">
                    {isClDirty ? <Badge variant="warning">Unsaved</Badge> : null}
                    {app.cover_letter_document?.last_generated_at ? (
                      <Badge
                        variant="info"
                        className="gap-1 font-mono tabular-nums"
                        title={formatAbsoluteTime(app.cover_letter_document.last_generated_at)}
                      >
                        <CheckCircle2 className="h-3 w-3" strokeWidth={1.5} />
                        PDF {formatCompactRelativeTime(app.cover_letter_document.last_generated_at)}
                      </Badge>
                    ) : null}
                  </div>
                </div>
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <CardDescription>
                    Plain-text cover letter — compiles only your Cover Letter PDF
                  </CardDescription>
                  <span className="font-mono text-[11px] tabular-nums text-muted-foreground">
                    {clLineCount} {clLineCount === 1 ? "line" : "lines"}
                    {app.cover_letter_document?.version
                      ? ` · v${app.cover_letter_document.version}`
                      : ""}
                  </span>
                </div>
              </CardHeader>
              <CardContent className="flex flex-1 flex-col space-y-3 pt-4">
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
                  className="flex-1 text-sm leading-6"
                />
                {clError ? (
                  <div
                    role="alert"
                    className="rounded-[8px] border border-status-danger-border bg-status-danger-bg p-3 font-mono text-xs text-status-danger whitespace-pre-wrap break-words"
                  >
                    {clError}
                  </div>
                ) : null}
                <div className="flex flex-col gap-2 border-t border-border pt-3 sm:flex-row sm:flex-wrap sm:items-center sm:justify-between">
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    disabled={saveCoverLetter.isPending || generateCoverLetterPdf.isPending}
                    onClick={(e) => void handleSaveCoverLetter(e)}
                  >
                    {saveCoverLetter.isPending ? (
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    ) : (
                      <Save className="h-3.5 w-3.5" strokeWidth={1.5} />
                    )}
                    {saveCoverLetter.isPending ? "Saving…" : "Save Cover Letter"}
                  </Button>
                  <Button
                    type="button"
                    size="sm"
                    disabled={generateCoverLetterPdf.isPending || saveCoverLetter.isPending}
                    onClick={(e) => void handleDownloadCoverLetterPdf(e)}
                  >
                    {generateCoverLetterPdf.isPending ? (
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    ) : (
                      <Download className="h-3.5 w-3.5" strokeWidth={1.5} />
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
          <Card className="border-brand-border bg-brand-subtle/35">
            <CardContent className="flex flex-col gap-3 p-4 sm:flex-row sm:items-center sm:justify-between sm:p-5">
              <div className="flex items-start gap-3">
                <span className="mt-0.5 inline-flex h-6 min-w-6 items-center justify-center rounded-[6px] border border-brand-border bg-card px-1.5 font-mono text-xs font-medium text-brand">
                  03
                </span>
                <div className="space-y-0.5">
                  <p className="text-sm font-medium text-foreground">
                    Step 3 — Submit on the company portal &amp; confirm
                  </p>
                  <p className="text-xs leading-5 text-muted-foreground">
                    Upload your downloaded PDFs on the job portal, then mark this role as Applied.
                  </p>
                </div>
              </div>
              <div className="flex flex-wrap items-center gap-2 shrink-0">
                {app.job_url ? (
                  <Button asChild variant="outline" size="sm">
                    <a href={app.job_url} target="_blank" rel="noreferrer">
                      Open Application Page
                      <ExternalLink className="h-3.5 w-3.5" strokeWidth={1.5} />
                    </a>
                  </Button>
                ) : null}
                {app.status === "preparing" ? (
                  <Button
                    variant="brand"
                    size="sm"
                    onClick={handleMarkAppliedClick}
                    disabled={updateStatus.isPending}
                  >
                    <Send className="h-3.5 w-3.5" strokeWidth={1.5} />
                    I&apos;ve Applied — Move to Applied
                  </Button>
                ) : (
                  <Badge variant="success">Tracked as {app.status.replace(/_/g, " ")}</Badge>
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
              <CardHeader className="border-b border-border pb-4">
                <CardTitle className="flex items-center gap-2">
                  <CalendarPlus className="h-4 w-4 text-brand" strokeWidth={1.5} />
                  Interviews &amp; assessments
                </CardTitle>
                <CardDescription>
                  Track screenings, coding tests, technical rounds, and outcomes
                </CardDescription>
              </CardHeader>
              <CardContent className="space-y-4 pt-5">
                {app.interviews.length > 0 ? (
                  <div className="space-y-2.5">
                    {app.interviews.map((iv) => {
                      const isRowBusy = updatingInterviewIds.has(iv.id);
                      return (
                        <div
                          key={iv.id}
                          className="rounded-[10px] border border-border bg-surface-subtle/45 p-3.5 space-y-2 text-sm"
                        >
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <div className="flex flex-wrap items-center gap-2">
                              <span className="font-medium text-foreground">{iv.round_name}</span>
                              <Badge variant="outline" className="capitalize">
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
                                <Trash2
                                  className="h-4 w-4 text-muted-foreground hover:text-destructive"
                                  strokeWidth={1.5}
                                />
                              </Button>
                            </div>
                          </div>
                          <div className="flex flex-wrap gap-x-3 gap-y-1 text-xs text-muted-foreground">
                            {iv.scheduled_at ? (
                              <span className="font-mono tabular-nums">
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
                                className="font-medium text-brand hover:underline"
                              >
                                Meeting link
                              </a>
                            ) : null}
                          </div>
                          {iv.notes ? (
                            <p className="text-xs leading-5 text-muted-foreground whitespace-pre-wrap break-words">
                              {iv.notes}
                            </p>
                          ) : null}
                        </div>
                      );
                    })}
                  </div>
                ) : (
                  <p className="text-sm text-muted-foreground">No interview rounds recorded yet</p>
                )}

                <form
                  onSubmit={(e) => void handleAddInterview(e)}
                  className="space-y-3 rounded-[10px] border border-dashed border-input bg-surface-subtle/30 p-4"
                >
                  <p className="text-xs font-medium text-muted-foreground">
                    Add interview or assessment round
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
                      placeholder="Interviewer or recruiter (optional)"
                    />
                    <Input
                      value={newInterview.meeting_url}
                      onChange={(e) =>
                        setNewInterview({ ...newInterview, meeting_url: e.target.value })
                      }
                      placeholder="Meeting or assessment link (optional)"
                    />
                  </div>
                  <Input
                    value={newInterview.notes}
                    onChange={(e) => setNewInterview({ ...newInterview, notes: e.target.value })}
                    placeholder="Prep notes or topics (optional)"
                  />
                  <div className="flex justify-end">
                    <Button type="submit" size="sm" disabled={createInterview.isPending}>
                      <Plus className="h-3.5 w-3.5" strokeWidth={1.5} />
                      {createInterview.isPending ? "Adding…" : "Add round"}
                    </Button>
                  </div>
                </form>
              </CardContent>
            </Card>

            {/* Recruiter, Compensation, Follow-up & Notes */}
            <Card>
              <CardHeader className="flex flex-row items-center justify-between gap-2 border-b border-border pb-4">
                <CardTitle>Contacts, compensation &amp; follow-up</CardTitle>
                {trackingDirty ? <Badge variant="warning">Unsaved changes</Badge> : null}
              </CardHeader>
              <CardContent className="pt-5">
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
                        placeholder="€65k–€75k"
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
                    <Button
                      type="submit"
                      variant="brand"
                      size="sm"
                      disabled={updateTracking.isPending || !trackingDirty}
                    >
                      {updateTracking.isPending ? (
                        <Loader2 className="h-3.5 w-3.5 animate-spin" />
                      ) : (
                        <Save className="h-3.5 w-3.5" strokeWidth={1.5} />
                      )}
                      {updateTracking.isPending ? "Saving…" : "Save details"}
                    </Button>
                  </div>
                </form>
              </CardContent>
            </Card>
          </div>

          {/* Right: Activity Timeline */}
          <Card className="h-fit">
            <CardHeader className="border-b border-border pb-4">
              <CardTitle>Activity history</CardTitle>
              <CardDescription>Audit trail of status changes and notes</CardDescription>
            </CardHeader>
            <CardContent className="space-y-4 pt-4">
              <form onSubmit={(e) => void handleAddNote(e)} className="flex gap-2">
                <Input
                  value={noteInput}
                  onChange={(e) => setNoteInput(e.target.value)}
                  placeholder="Add a note"
                  aria-label="Timeline note"
                />
                <Button type="submit" size="sm" disabled={addNote.isPending || !noteInput.trim()}>
                  Add
                </Button>
              </form>

              <ul className="relative space-y-3.5 border-l border-border pl-4">
                {app.events.map((ev) => (
                  <li key={ev.id} className="relative space-y-0.5 text-xs">
                    <span
                      aria-hidden="true"
                      className="absolute -left-[20.5px] top-1.5 h-2 w-2 rounded-full bg-brand"
                    />
                    <p className="font-medium text-foreground break-words">
                      {ev.message || ev.event_type.replace(/_/g, " ")}
                    </p>
                    <p
                      className="font-mono text-[11px] tabular-nums text-muted-foreground"
                      title={formatAbsoluteTime(ev.created_at)}
                    >
                      {formatCompactRelativeTime(ev.created_at)}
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
          <CardHeader className="border-b border-border pb-4">
            <CardTitle>Saved job description</CardTitle>
            <CardDescription>
              Snapshot captured when you started this application (used for [job_description])
            </CardDescription>
          </CardHeader>
          <CardContent className="pt-5">
            {app.job_description ? (
              <div className="max-w-[72ch] whitespace-pre-wrap break-words text-sm leading-6 text-foreground-secondary">
                {app.job_description}
              </div>
            ) : (
              <p className="text-sm text-muted-foreground">No job description saved</p>
            )}
          </CardContent>
        </Card>
      ) : null}

      <ConfirmDialog
        open={confirmMarkApplied}
        onOpenChange={setConfirmMarkApplied}
        title="Mark as Applied without generating a CV PDF?"
        description="You haven't downloaded a tailored CV PDF for this application yet. If you already applied (e.g. Quick Apply), you can still mark it as Applied."
        confirmLabel="Yes, mark as Applied"
        isPending={updateStatus.isPending}
        onConfirm={() => {
          void handleStatusChange("applied").then((ok) => {
            if (ok) setConfirmMarkApplied(false);
          });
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
