import { Download, Loader2, Save } from "lucide-react";
import { useEffect, useState } from "react";
import { toast } from "sonner";

import {
  triggerBlobDownload,
  useApplicationSettingsQuery,
  useTestBaseCvPdfMutation,
  useUpdateApplicationSettingsMutation,
} from "@/api/queries/applications";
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
import { Skeleton } from "@/components/ui/skeleton";
import { Textarea } from "@/components/ui/textarea";
import { toUiError } from "@/lib/errors";

function previewFilename(pattern: string, candidateName: string, docLabel: string): string {
  const clean = (s: string) => s.replace(/[^A-Za-z0-9]+/g, "_").replace(/^_|_$/g, "");
  const out = (pattern || "{candidate_name}_{job_title}_{company_name}_{doc_type}")
    .replaceAll("{candidate_name}", clean(candidateName || "Candidate_Name"))
    .replaceAll("{job_title}", "Backend_Engineer")
    .replaceAll("{company_name}", "NavVis")
    .replaceAll("{doc_type}", docLabel)
    .replace(/[^A-Za-z0-9._-]+/g, "_")
    .replace(/_+/g, "_")
    .replace(/^[._-]+|[._-]+$/g, "");
  return `${out || "Document"}.pdf`;
}

export function ApplicationSettingsPage() {
  const settingsQuery = useApplicationSettingsQuery();
  const updateSettings = useUpdateApplicationSettingsMutation();
  const testBaseCv = useTestBaseCvPdfMutation();

  const [candidateName, setCandidateName] = useState("");
  const [filenamePattern, setFilenamePattern] = useState(
    "{candidate_name}_{job_title}_{company_name}_{doc_type}",
  );
  const [promptTemplate, setPromptTemplate] = useState("");
  const [baseCvYaml, setBaseCvYaml] = useState("");
  const [testCvError, setTestCvError] = useState<string | null>(null);
  const [initialized, setInitialized] = useState(false);

  const isDirty =
    initialized &&
    Boolean(settingsQuery.data) &&
    (candidateName !== (settingsQuery.data?.candidate_name ?? "") ||
      filenamePattern !== (settingsQuery.data?.filename_pattern ?? "") ||
      promptTemplate !== (settingsQuery.data?.prompt_template ?? "") ||
      baseCvYaml !== (settingsQuery.data?.base_cv_yaml ?? ""));

  useEffect(() => {
    if (settingsQuery.data && (!initialized || !isDirty)) {
      setCandidateName(settingsQuery.data.candidate_name ?? "");
      setFilenamePattern(settingsQuery.data.filename_pattern ?? "");
      setPromptTemplate(settingsQuery.data.prompt_template ?? "");
      setBaseCvYaml(settingsQuery.data.base_cv_yaml ?? "");
      setInitialized(true);
    }
  }, [settingsQuery.data, initialized, isDirty]);

  async function handleSave() {
    if (updateSettings.isPending || !isDirty) return;
    try {
      const saved = await updateSettings.mutateAsync({
        candidate_name: candidateName,
        filename_pattern: filenamePattern,
        prompt_template: promptTemplate,
        base_cv_yaml: baseCvYaml.trim() ? baseCvYaml : null,
      });
      setCandidateName(saved.candidate_name ?? "");
      setFilenamePattern(saved.filename_pattern ?? "");
      setPromptTemplate(saved.prompt_template ?? "");
      setBaseCvYaml(saved.base_cv_yaml ?? "");
      toast.success("Application prompt & PDF settings saved");
    } catch (err) {
      toast.error(toUiError(err).message);
    }
  }

  async function handleTestBaseCv() {
    if (testBaseCv.isPending) return;
    if (!baseCvYaml.trim()) {
      toast.error("Paste a Base RenderCV YAML first");
      return;
    }
    setTestCvError(null);
    try {
      const { blob, filename } = await testBaseCv.mutateAsync(baseCvYaml);
      triggerBlobDownload(blob, filename);
      toast.success(`Rendered test PDF: ${filename}`);
    } catch (err) {
      const msg = toUiError(err).message;
      setTestCvError(msg);
      toast.error("Base CV PDF compilation failed");
    }
  }

  if (settingsQuery.isLoading) {
    return (
      <div className="space-y-4">
        <Skeleton className="h-10 w-64" />
        <Skeleton className="h-80 w-full" />
      </div>
    );
  }

  if (settingsQuery.isError) {
    return (
      <ErrorState
        title="Could not load application settings"
        description="Failed to load prompt and RenderCV configuration."
        onRetry={() => void settingsQuery.refetch()}
      />
    );
  }

  const placeholders = settingsQuery.data?.supported_placeholders ?? [
    "[job_description]",
    "[job_title]",
    "[company_name]",
    "[location]",
    "[work_mode]",
    "[apply_url]",
    "[candidate_name]",
    "[base_cv_yaml]",
  ];

  return (
    <div className="space-y-6">
      <PageHeader
        backTo="/applications"
        backLabel="Applications"
        title="Prompt & CV Settings"
        description="Configure your AI prompt template, Base RenderCV YAML, and PDF download filenames"
        badge={isDirty ? <Badge variant="warning">Unsaved changes</Badge> : undefined}
        actions={
          <Button
            variant="brand"
            size="sm"
            disabled={updateSettings.isPending || !isDirty}
            onClick={() => void handleSave()}
          >
            {updateSettings.isPending ? (
              <Loader2 className="h-4 w-4 animate-spin" />
            ) : (
              <Save className="h-4 w-4" strokeWidth={1.5} />
            )}
            {updateSettings.isPending ? "Saving…" : "Save settings"}
          </Button>
        }
      />

      <div className="grid gap-6 lg:grid-cols-2">
        <Card>
          <CardHeader className="border-b border-border pb-4">
            <CardTitle>PDF filename configuration</CardTitle>
            <CardDescription>
              Controls the filename of downloaded CV and cover letter PDFs
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-4 pt-5">
            <div className="space-y-1.5">
              <Label htmlFor="cand-name">Your full name</Label>
              <Input
                id="cand-name"
                value={candidateName}
                onChange={(e) => setCandidateName(e.target.value)}
                placeholder="Alex Rivera"
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="file-pat">Filename pattern</Label>
              <Input
                id="file-pat"
                value={filenamePattern}
                onChange={(e) => setFilenamePattern(e.target.value)}
                className="font-mono text-xs"
              />
              <p className="text-xs leading-5 text-muted-foreground">
                Tokens: <code className="font-mono">{"{candidate_name}"}</code>,{" "}
                <code className="font-mono">{"{job_title}"}</code>,{" "}
                <code className="font-mono">{"{company_name}"}</code>,{" "}
                <code className="font-mono">{"{doc_type}"}</code>
              </p>
            </div>
            <div className="rounded-[10px] border border-border bg-surface-subtle/55 p-3.5 text-xs space-y-1.5">
              <p className="font-medium text-muted-foreground">Live output preview</p>
              <p className="break-all font-mono text-foreground">
                {previewFilename(filenamePattern, candidateName, "CV")}
              </p>
              <p className="break-all font-mono text-foreground">
                {previewFilename(filenamePattern, candidateName, "Cover_Letter")}
              </p>
            </div>
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="border-b border-border pb-4">
            <CardTitle>Base RenderCV YAML (optional)</CardTitle>
            <CardDescription>
              Injected whenever your prompt uses <code className="font-mono">[base_cv_yaml]</code>{" "}
              and pre-filled into new applications
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-3 pt-5">
            <Textarea
              aria-label="Base CV YAML"
              rows={10}
              value={baseCvYaml}
              onChange={(e) => {
                setBaseCvYaml(e.target.value);
                if (testCvError) setTestCvError(null);
              }}
              placeholder={"cv:\n  name: Your Name\n  sections:\n    experience: ..."}
              className="font-mono text-xs leading-5"
            />
            {testCvError ? (
              <div
                role="alert"
                className="rounded-[8px] border border-status-danger-border bg-status-danger-bg p-3 font-mono text-xs text-status-danger whitespace-pre-wrap break-words"
              >
                {testCvError}
              </div>
            ) : null}
            <div className="flex justify-end">
              <Button
                variant="outline"
                size="sm"
                disabled={testBaseCv.isPending || !baseCvYaml.trim()}
                onClick={() => void handleTestBaseCv()}
              >
                {testBaseCv.isPending ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <Download className="h-3.5 w-3.5" strokeWidth={1.5} />
                )}
                {testBaseCv.isPending ? "Compiling…" : "Test Render Base CV PDF"}
              </Button>
            </div>
          </CardContent>
        </Card>
      </div>

      <Card>
        <CardHeader className="border-b border-border pb-4">
          <CardTitle>AI prompt template (CV &amp; cover letter)</CardTitle>
          <CardDescription>
            Click any placeholder to append it. FitPath replaces{" "}
            <code className="font-mono">[job_description]</code> and other tokens automatically.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-3 pt-5">
          <div className="flex flex-wrap gap-1.5">
            {placeholders.map((ph) => (
              <button
                key={ph}
                type="button"
                onClick={() =>
                  setPromptTemplate((prev) => `${prev}${prev.endsWith("\n") ? "" : "\n"}${ph}`)
                }
                className="min-h-9 sm:min-h-0 rounded-[6px] border border-border bg-surface-subtle/70 px-2.5 py-1 font-mono text-xs text-foreground transition-colors duration-150 hover:border-brand-border hover:bg-brand-subtle hover:text-brand cursor-pointer"
              >
                {ph}
              </button>
            ))}
          </div>
          <Textarea
            aria-label="Prompt template"
            rows={16}
            value={promptTemplate}
            onChange={(e) => setPromptTemplate(e.target.value)}
            className="font-mono text-xs leading-5"
          />
        </CardContent>
      </Card>
    </div>
  );
}
