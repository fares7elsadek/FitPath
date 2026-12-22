import { ArrowLeft, Download, Save } from "lucide-react";
import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { toast } from "sonner";

import {
  triggerBlobDownload,
  useApplicationSettingsQuery,
  useTestBaseCvPdfMutation,
  useUpdateApplicationSettingsMutation,
} from "@/api/queries/applications";
import { PageHeader } from "@/components/common/PageHeader";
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
    .replaceAll("{candidate_name}", clean(candidateName || "Fares_Elsadek"))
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
  const [initialized, setInitialized] = useState(false);

  useEffect(() => {
    if (settingsQuery.data && !initialized) {
      setCandidateName(settingsQuery.data.candidate_name ?? "");
      setFilenamePattern(settingsQuery.data.filename_pattern ?? "");
      setPromptTemplate(settingsQuery.data.prompt_template ?? "");
      setBaseCvYaml(settingsQuery.data.base_cv_yaml ?? "");
      setInitialized(true);
    }
  }, [settingsQuery.data, initialized]);

  async function handleSave() {
    try {
      await updateSettings.mutateAsync({
        candidate_name: candidateName,
        filename_pattern: filenamePattern,
        prompt_template: promptTemplate,
        base_cv_yaml: baseCvYaml.trim() ? baseCvYaml : null,
      });
      toast.success("Application prompt & PDF settings saved");
    } catch (err) {
      toast.error(toUiError(err).message);
    }
  }

  async function handleTestBaseCv() {
    if (!baseCvYaml.trim()) {
      toast.error("Paste a Base RenderCV YAML first.");
      return;
    }
    try {
      const { blob, filename } = await testBaseCv.mutateAsync(baseCvYaml);
      triggerBlobDownload(blob, filename);
      toast.success(`Rendered test PDF: ${filename}`);
    } catch (err) {
      toast.error(toUiError(err).message);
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
      <div className="flex items-center gap-2 text-sm text-muted-foreground">
        <Link to="/applications" className="inline-flex items-center gap-1 hover:text-foreground">
          <ArrowLeft className="h-4 w-4" />
          Applications
        </Link>
      </div>

      <PageHeader
        title="Prompt & CV Settings"
        description="Configure your AI prompt template ([job_description]), Base RenderCV YAML, and PDF download filenames."
        actions={
          <Button size="sm" disabled={updateSettings.isPending} onClick={() => void handleSave()}>
            <Save className="h-4 w-4" />
            {updateSettings.isPending ? "Saving…" : "Save settings"}
          </Button>
        }
      />

      <div className="grid gap-6 lg:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle>PDF Filename Configuration</CardTitle>
            <CardDescription>
              Controls the filename of downloaded CV and Cover Letter PDFs.
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            <div className="space-y-1.5">
              <Label htmlFor="cand-name">Your full name</Label>
              <Input
                id="cand-name"
                value={candidateName}
                onChange={(e) => setCandidateName(e.target.value)}
                placeholder="e.g. Fares Elsadek"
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
              <p className="text-[11px] text-muted-foreground">
                Tokens:{" "}
                <code>{"{candidate_name}"}</code>, <code>{"{job_title}"}</code>,{" "}
                <code>{"{company_name}"}</code>, <code>{"{doc_type}"}</code>
              </p>
            </div>
            <div className="rounded-md border border-border bg-muted/40 p-3 text-xs space-y-1">
              <p className="font-medium text-muted-foreground">Live preview:</p>
              <p className="font-mono">{previewFilename(filenamePattern, candidateName, "CV")}</p>
              <p className="font-mono">
                {previewFilename(filenamePattern, candidateName, "Cover_Letter")}
              </p>
            </div>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>Base RenderCV YAML (Optional)</CardTitle>
            <CardDescription>
              Injected whenever your prompt uses <code>[base_cv_yaml]</code> and pre-filled into new
              applications.
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-3">
            <Textarea
              aria-label="Base CV YAML"
              rows={10}
              value={baseCvYaml}
              onChange={(e) => setBaseCvYaml(e.target.value)}
              placeholder={"cv:\n  name: Fares Elsadek\n  sections:\n    experience: ..."}
              className="font-mono text-xs"
            />
            <div className="flex justify-end">
              <Button
                variant="outline"
                size="sm"
                disabled={testBaseCv.isPending || !baseCvYaml.trim()}
                onClick={() => void handleTestBaseCv()}
              >
                <Download className="h-3.5 w-3.5" />
                {testBaseCv.isPending ? "Compiling…" : "Test Render Base CV PDF"}
              </Button>
            </div>
          </CardContent>
        </Card>
      </div>

      <Card>
        <CardHeader>
          <CardTitle>AI Prompt Template (Combined CV + Cover Letter)</CardTitle>
          <CardDescription>
            Click any placeholder chip to append it. FitPath replaces{" "}
            <code>[job_description]</code> and other tokens automatically for each application.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-3">
          <div className="flex flex-wrap gap-1.5">
            {placeholders.map((ph) => (
              <button
                key={ph}
                type="button"
                onClick={() => setPromptTemplate((prev) => `${prev}${prev.endsWith("\n") ? "" : "\n"}${ph}`)}
                className="rounded border border-border bg-muted/50 px-2 py-0.5 font-mono text-xs hover:bg-accent cursor-pointer"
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
            className="font-mono text-xs"
          />
        </CardContent>
      </Card>
    </div>
  );
}
