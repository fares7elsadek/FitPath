import {
  ChevronDown,
  ChevronRight,
  Cpu,
  KeyRound,
  Loader2,
  Pencil,
  Plus,
  ShieldCheck,
  Trash2,
} from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";

import {
  useAIModelsQuery,
  useCreateAIModelMutation,
  useDeleteAIModelMutation,
  useUpdateAIModelMutation,
} from "@/api/queries/filters";
import type {
  AIModel,
  AIProvider,
  CreateAIModelRequest,
  UpdateAIModelRequest,
} from "@/api/types";
import { ConfirmDialog } from "@/components/common/ConfirmDialog";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select } from "@/components/ui/select";
import { Skeleton } from "@/components/ui/skeleton";
import { Switch } from "@/components/ui/switch";
import { toUiError } from "@/lib/errors";
import { cn } from "@/lib/utils";

const PROVIDER_OPTIONS: { value: AIProvider; label: string; supported: boolean }[] = [
  { value: "gemini", label: "Google Gemini", supported: true },
  { value: "openai", label: "OpenAI (coming soon)", supported: false },
  { value: "anthropic", label: "Anthropic (coming soon)", supported: false },
  { value: "deepseek", label: "DeepSeek (coming soon)", supported: false },
  { value: "mistral", label: "Mistral (coming soon)", supported: false },
];

const GEMINI_PRESETS = [
  "gemini-2.5-flash-lite",
  "gemini-2.5-flash",
  "gemini-2.0-flash",
];

interface AIModelFormState {
  agent_name: string;
  provider: AIProvider;
  model_id: string;
  priority: number;
  enabled: boolean;
  api_key: string;
  max_requests_per_day: number;
  jobs_batch_size: number;
  max_batches_per_run: number;
  min_seconds_between_requests: number;
  approval_min_match_pct: number;
  temperature: number;
  input_tokens_per_job: number;
  output_tokens_per_job: number;
  max_input_tokens: number;
  max_output_tokens: number;
}

function defaultFormState(nextPriority: number): AIModelFormState {
  return {
    agent_name: "Fitpathy",
    provider: "gemini",
    model_id: "gemini-2.5-flash-lite",
    priority: nextPriority,
    enabled: true,
    api_key: "",
    max_requests_per_day: 400,
    jobs_batch_size: 10,
    max_batches_per_run: 5,
    min_seconds_between_requests: 20,
    approval_min_match_pct: 60,
    temperature: 0.1,
    input_tokens_per_job: 700,
    output_tokens_per_job: 180,
    max_input_tokens: 16000,
    max_output_tokens: 4096,
  };
}

function modelToFormState(m: AIModel): AIModelFormState {
  return {
    agent_name: m.agent_name,
    provider: m.provider,
    model_id: m.model_id,
    priority: m.priority,
    enabled: m.enabled,
    api_key: "",
    max_requests_per_day: m.max_requests_per_day,
    jobs_batch_size: m.jobs_batch_size,
    max_batches_per_run: m.max_batches_per_run,
    min_seconds_between_requests: m.min_seconds_between_requests,
    approval_min_match_pct: m.approval_min_match_pct,
    temperature: m.temperature,
    input_tokens_per_job: m.input_tokens_per_job,
    output_tokens_per_job: m.output_tokens_per_job,
    max_input_tokens: m.max_input_tokens,
    max_output_tokens: m.max_output_tokens,
  };
}

export function AIModelsSection() {
  const modelsQuery = useAIModelsQuery();
  const createMutation = useCreateAIModelMutation();
  // Isolated mutations so row switch toggles never freeze or lock the Edit modal
  const toggleMutation = useUpdateAIModelMutation();
  const saveEditMutation = useUpdateAIModelMutation();
  const deleteMutation = useDeleteAIModelMutation();

  const [dialogOpen, setDialogOpen] = useState(false);
  const [editingModel, setEditingModel] = useState<AIModel | null>(null);
  const [form, setForm] = useState<AIModelFormState>(() => defaultFormState(1));
  const [showAdvanced, setShowAdvanced] = useState(false);
  const [togglingIds, setTogglingIds] = useState<Record<string, boolean>>({});
  const [deleteTarget, setDeleteTarget] = useState<AIModel | null>(null);

  const models = modelsQuery.data?.items ?? [];
  const nextPriority =
    models.length > 0 ? Math.max(...models.map((m) => m.priority)) + 1 : 1;

  const enabledModels = models.filter((m) => m.enabled);
  const availableModels = enabledModels.filter((m) => m.has_capacity);
  const totalUsed = enabledModels.reduce((acc, m) => acc + m.batches_used_today, 0);
  const totalLimit = enabledModels.reduce((acc, m) => acc + m.max_requests_per_day, 0);

  function openCreateDialog() {
    setEditingModel(null);
    setForm(defaultFormState(nextPriority));
    setShowAdvanced(false);
    setDialogOpen(true);
  }

  function openEditDialog(model: AIModel) {
    setEditingModel(model);
    setForm(modelToFormState(model));
    setShowAdvanced(false);
    setDialogOpen(true);
  }

  async function handleToggleEnabled(model: AIModel, nextEnabled: boolean) {
    if (togglingIds[model.id]) return;
    setTogglingIds((prev) => ({ ...prev, [model.id]: true }));
    try {
      await toggleMutation.mutateAsync({
        modelId: model.id,
        body: { enabled: nextEnabled },
      });
      toast.success(
        nextEnabled
          ? `Enabled ${model.model_id} (priority #${model.priority})`
          : `Disabled ${model.model_id}`,
      );
    } catch (err) {
      toast.error(toUiError(err).message);
    } finally {
      setTogglingIds((prev) => {
        const next = { ...prev };
        delete next[model.id];
        return next;
      });
    }
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (createMutation.isPending || saveEditMutation.isPending) return;

    const trimmedModel = form.model_id.trim();
    if (!trimmedModel) {
      toast.error("Enter a model ID (for example, gemini-2.5-flash-lite).");
      return;
    }

    if (!editingModel && !form.api_key.trim()) {
      toast.error("API key is required when adding a new model.");
      return;
    }

    try {
      if (editingModel) {
        const payload: UpdateAIModelRequest = {
          agent_name: form.agent_name.trim() || "Fitpathy",
          provider: form.provider,
          model_id: trimmedModel,
          priority: form.priority,
          enabled: form.enabled,
          max_requests_per_day: form.max_requests_per_day,
          jobs_batch_size: form.jobs_batch_size,
          max_batches_per_run: form.max_batches_per_run,
          min_seconds_between_requests: form.min_seconds_between_requests,
          approval_min_match_pct: form.approval_min_match_pct,
          temperature: form.temperature,
          input_tokens_per_job: form.input_tokens_per_job,
          output_tokens_per_job: form.output_tokens_per_job,
          max_input_tokens: form.max_input_tokens,
          max_output_tokens: form.max_output_tokens,
        };
        if (form.api_key.trim()) {
          payload.api_key = form.api_key.trim();
        }
        await saveEditMutation.mutateAsync({ modelId: editingModel.id, body: payload });
        toast.success(`Updated ${trimmedModel}`);
      } else {
        const payload: CreateAIModelRequest = {
          agent_name: form.agent_name.trim() || "Fitpathy",
          provider: form.provider,
          model_id: trimmedModel,
          priority: form.priority,
          enabled: form.enabled,
          api_key: form.api_key.trim(),
          max_requests_per_day: form.max_requests_per_day,
          jobs_batch_size: form.jobs_batch_size,
          max_batches_per_run: form.max_batches_per_run,
          min_seconds_between_requests: form.min_seconds_between_requests,
          approval_min_match_pct: form.approval_min_match_pct,
          temperature: form.temperature,
          input_tokens_per_job: form.input_tokens_per_job,
          output_tokens_per_job: form.output_tokens_per_job,
          max_input_tokens: form.max_input_tokens,
          max_output_tokens: form.max_output_tokens,
        };
        await createMutation.mutateAsync(payload);
        toast.success(`Added ${trimmedModel} (priority #${form.priority})`);
      }
      setDialogOpen(false);
      setEditingModel(null);
    } catch (err) {
      toast.error(toUiError(err).message);
    }
  }

  async function handleConfirmDelete() {
    if (!deleteTarget || deleteMutation.isPending) return;
    try {
      await deleteMutation.mutateAsync(deleteTarget.id);
      toast.success(`Removed ${deleteTarget.model_id}`);
      setDeleteTarget(null);
    } catch (err) {
      toast.error(toUiError(err).message);
    }
  }

  const isSaving = createMutation.isPending || saveEditMutation.isPending;

  return (
    <>
      <Card>
        <CardHeader className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
          <div className="space-y-1">
            <CardTitle className="flex items-center gap-2">
              <Cpu className="h-4 w-4 text-agent" strokeWidth={1.5} />
              AI models &amp; daily quota pool
            </CardTitle>
            <CardDescription>
              Add multiple models or API keys to increase daily evaluation capacity. Fitpathy picks
              the highest-priority enabled model with remaining quota and rolls over automatically.
            </CardDescription>
          </div>
          <Button variant="brand" size="sm" onClick={openCreateDialog} className="shrink-0">
            <Plus className="h-4 w-4" strokeWidth={1.5} />
            Add model
          </Button>
        </CardHeader>

        <CardContent className="space-y-4">
          {modelsQuery.isLoading ? (
            <div className="space-y-2.5">
              <Skeleton className="h-16 w-full" />
              <Skeleton className="h-16 w-full" />
            </div>
          ) : modelsQuery.isError ? (
            <div className="flex items-center justify-between gap-3 rounded-lg border border-status-danger-border bg-status-danger-bg px-3.5 py-3 text-xs text-status-danger">
              <span>Could not load configured AI models.</span>
              <Button
                variant="outline"
                size="sm"
                onClick={() => void modelsQuery.refetch()}
              >
                Retry
              </Button>
            </div>
          ) : models.length === 0 ? (
            <div className="rounded-xl border border-dashed border-input bg-surface-subtle/40 px-4 py-6 text-center">
              <p className="text-sm font-medium text-foreground">No AI models configured</p>
              <p className="mx-auto mt-1 max-w-md text-xs leading-5 text-muted-foreground">
                Fitpathy will stay paused until you add and enable at least one AI model with
                available daily capacity. API keys are encrypted at rest before being stored.
              </p>
              <Button size="sm" variant="outline" className="mt-3" onClick={openCreateDialog}>
                <Plus className="h-4 w-4" strokeWidth={1.5} />
                Add your first AI model
              </Button>
            </div>
          ) : (
            <>
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-border bg-surface-subtle/50 px-3.5 py-2 text-xs text-muted-foreground">
                <div className="flex flex-wrap items-center gap-3">
                  <span>
                    Active pool:{" "}
                    <span className="font-mono font-medium tabular-nums text-foreground">
                      {availableModels.length}/{enabledModels.length}
                    </span>{" "}
                    ready
                  </span>
                  <span aria-hidden="true">·</span>
                  <span>
                    24h quota:{" "}
                    <span className="font-mono font-medium tabular-nums text-foreground">
                      {totalUsed}/{totalLimit}
                    </span>{" "}
                    batches
                  </span>
                </div>
                <span className="inline-flex items-center gap-1 text-muted-foreground">
                  <ShieldCheck className="h-3.5 w-3.5 text-status-success" strokeWidth={1.5} />
                  API keys encrypted at rest
                </span>
              </div>

              <div className="space-y-2.5">
                {models.map((m) => {
                  const pct =
                    m.max_requests_per_day > 0
                      ? Math.min(
                          100,
                          Math.round((m.batches_used_today / m.max_requests_per_day) * 100),
                        )
                      : 0;
                  const isToggling = Boolean(togglingIds[m.id]);

                  return (
                    <div
                      key={m.id}
                      className={cn(
                        "rounded-xl border p-3.5 transition-colors duration-150",
                        m.enabled
                          ? "border-border bg-card"
                          : "border-border/70 bg-surface-subtle/40 opacity-80",
                      )}
                    >
                      <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
                        <div className="min-w-0 space-y-1.5">
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="inline-flex h-5 items-center rounded-md border border-border bg-surface-subtle px-1.5 font-mono text-[11px] font-medium tabular-nums text-foreground">
                              #{m.priority}
                            </span>
                            <span className="truncate font-mono text-sm font-medium text-foreground">
                              {m.model_id}
                            </span>
                            <Badge variant="muted" className="capitalize">
                              {m.provider}
                            </Badge>
                            {!m.enabled ? (
                              <Badge variant="muted">Disabled</Badge>
                            ) : m.has_capacity ? (
                              <Badge variant="success">Available</Badge>
                            ) : (
                              <Badge variant="warning">Daily cap</Badge>
                            )}
                          </div>

                          <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted-foreground">
                            <span className="inline-flex items-center gap-1 font-mono">
                              <KeyRound className="h-3 w-3" strokeWidth={1.5} />
                              {m.api_key_preview}
                            </span>
                            <span className="font-mono tabular-nums">
                              Batch: {m.jobs_batch_size}
                            </span>
                            <span className="font-mono tabular-nums">
                              Min match: {m.approval_min_match_pct}%
                            </span>
                            <span className="font-mono tabular-nums">
                              Delay: {m.min_seconds_between_requests}s
                            </span>
                          </div>
                        </div>

                        <div className="flex shrink-0 items-center justify-between gap-3 sm:justify-end">
                          <div className="flex items-center gap-2">
                            <Label
                              htmlFor={`ai-model-enabled-${m.id}`}
                              className="text-xs font-normal text-muted-foreground"
                            >
                              Enabled
                            </Label>
                            <Switch
                              id={`ai-model-enabled-${m.id}`}
                              aria-label={`Toggle ${m.model_id}`}
                              checked={m.enabled}
                              disabled={isToggling}
                              onCheckedChange={(checked) =>
                                void handleToggleEnabled(m, checked)
                              }
                            />
                          </div>
                          <div className="flex items-center gap-1">
                            <Button
                              type="button"
                              variant="ghost"
                              size="icon"
                              aria-label={`Edit ${m.model_id}`}
                              onClick={() => openEditDialog(m)}
                            >
                              <Pencil className="h-4 w-4" strokeWidth={1.5} />
                            </Button>
                            <Button
                              type="button"
                              variant="ghost"
                              size="icon"
                              aria-label={`Delete ${m.model_id}`}
                              onClick={() => setDeleteTarget(m)}
                              className="text-muted-foreground hover:text-status-danger"
                            >
                              <Trash2 className="h-4 w-4" strokeWidth={1.5} />
                            </Button>
                          </div>
                        </div>
                      </div>

                      <div className="mt-3 space-y-1">
                        <div className="flex items-center justify-between text-xs text-muted-foreground">
                          <span>Daily batch usage (rolling 24h)</span>
                          <span className="font-mono tabular-nums text-foreground">
                            {m.batches_used_today} / {m.max_requests_per_day}
                          </span>
                        </div>
                        <div
                          className="h-1.5 w-full overflow-hidden rounded-full bg-surface-subtle"
                          role="progressbar"
                          aria-label={`${m.model_id} daily quota usage`}
                          aria-valuenow={pct}
                          aria-valuemin={0}
                          aria-valuemax={100}
                        >
                          <div
                            className={cn(
                              "h-full w-full transition-transform duration-200 origin-left",
                              pct >= 100
                                ? "bg-status-warning"
                                : m.enabled
                                  ? "bg-agent"
                                  : "bg-muted-foreground/40",
                            )}
                            style={{ transform: `scaleX(${pct / 100})` }}
                          />
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            </>
          )}
        </CardContent>
      </Card>

      {/* Add / Edit AI Model Dialog */}
      <Dialog
        open={dialogOpen}
        onOpenChange={(nextOpen) => {
          if (isSaving && !nextOpen) return;
          setDialogOpen(nextOpen);
        }}
      >
        <DialogContent className="max-w-xl">
          <DialogHeader>
            <DialogTitle>{editingModel ? "Edit AI model" : "Add AI model"}</DialogTitle>
            <DialogDescription>
              {editingModel
                ? "Update priority, daily quota, or model settings. Leave API key blank to keep the existing encrypted key."
                : "Your API key is encrypted using the server encryption key before saving to the database."}
            </DialogDescription>
          </DialogHeader>

          <form onSubmit={(e) => void handleSubmit(e)} className="space-y-4">
            <div className="grid gap-4 sm:grid-cols-2">
              <div className="space-y-1.5">
                <Label htmlFor="ai-provider">Provider</Label>
                <Select
                  id="ai-provider"
                  value={form.provider}
                  onChange={(e) =>
                    setForm((prev) => ({ ...prev, provider: e.target.value as AIProvider }))
                  }
                  wrapperClassName="w-full"
                >
                  {PROVIDER_OPTIONS.map((opt) => (
                    <option key={opt.value} value={opt.value} disabled={!opt.supported}>
                      {opt.label}
                    </option>
                  ))}
                </Select>
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="ai-priority">Priority (1 = highest)</Label>
                <Input
                  id="ai-priority"
                  type="number"
                  min={1}
                  max={1000}
                  required
                  value={form.priority}
                  onChange={(e) =>
                    setForm((prev) => ({
                      ...prev,
                      priority: Math.max(1, Number(e.target.value) || 1),
                    }))
                  }
                />
              </div>
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="ai-model-id">Model ID</Label>
              <Input
                id="ai-model-id"
                required
                value={form.model_id}
                onChange={(e) => setForm((prev) => ({ ...prev, model_id: e.target.value }))}
                placeholder="gemini-2.5-flash-lite"
                className="font-mono text-sm"
              />
              {form.provider === "gemini" ? (
                <div className="flex flex-wrap gap-1.5 pt-1">
                  {GEMINI_PRESETS.map((preset) => (
                    <button
                      key={preset}
                      type="button"
                      onClick={() => setForm((prev) => ({ ...prev, model_id: preset }))}
                      className={cn(
                        "rounded-md border px-2 py-0.5 font-mono text-[11px] transition-colors duration-150 cursor-pointer",
                        form.model_id === preset
                          ? "border-brand-border bg-brand-subtle text-foreground"
                          : "border-border bg-surface-subtle text-muted-foreground hover:text-foreground",
                      )}
                    >
                      {preset}
                    </button>
                  ))}
                </div>
              ) : null}
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="ai-api-key">
                API key{" "}
                {editingModel ? (
                  <span className="font-normal text-muted-foreground">
                    (current: {editingModel.api_key_preview})
                  </span>
                ) : null}
              </Label>
              <Input
                id="ai-api-key"
                type="password"
                autoComplete="new-password"
                required={!editingModel}
                value={form.api_key}
                onChange={(e) => setForm((prev) => ({ ...prev, api_key: e.target.value }))}
                placeholder={
                  editingModel
                    ? "Leave blank to keep existing encrypted key"
                    : "Paste your provider API key"
                }
                className="font-mono text-sm"
              />
            </div>

            <div className="grid gap-4 sm:grid-cols-2">
              <div className="space-y-1.5">
                <Label htmlFor="ai-daily-limit">Daily batch limit (requests / 24h)</Label>
                <Input
                  id="ai-daily-limit"
                  type="number"
                  min={1}
                  max={100000}
                  required
                  value={form.max_requests_per_day}
                  onChange={(e) =>
                    setForm((prev) => ({
                      ...prev,
                      max_requests_per_day: Math.max(1, Number(e.target.value) || 1),
                    }))
                  }
                />
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="ai-batch-size">Jobs per batch</Label>
                <Input
                  id="ai-batch-size"
                  type="number"
                  min={1}
                  max={50}
                  required
                  value={form.jobs_batch_size}
                  onChange={(e) =>
                    setForm((prev) => ({
                      ...prev,
                      jobs_batch_size: Math.max(1, Number(e.target.value) || 1),
                    }))
                  }
                />
              </div>
            </div>

            <div className="flex items-center justify-between gap-4 rounded-lg border border-border bg-surface-subtle/40 px-3.5 py-2.5">
              <div className="space-y-0.5">
                <p className="text-sm font-medium text-foreground">Enabled for evaluation</p>
                <p className="text-xs text-muted-foreground">
                  Disabled models are skipped by the scheduler and manual runs.
                </p>
              </div>
              <Switch
                aria-label="Enabled for evaluation"
                checked={form.enabled}
                onCheckedChange={(checked) => setForm((prev) => ({ ...prev, enabled: checked }))}
              />
            </div>

            {/* Collapsible advanced tuning */}
            <div className="rounded-lg border border-border">
              <button
                type="button"
                onClick={() => setShowAdvanced((v) => !v)}
                className="flex w-full items-center justify-between px-3.5 py-2.5 text-xs font-medium text-muted-foreground hover:text-foreground cursor-pointer"
              >
                <span>Advanced rate limit &amp; token settings</span>
                {showAdvanced ? (
                  <ChevronDown className="h-4 w-4" strokeWidth={1.5} />
                ) : (
                  <ChevronRight className="h-4 w-4" strokeWidth={1.5} />
                )}
              </button>
              {showAdvanced ? (
                <div className="grid gap-3 border-t border-border p-3.5 sm:grid-cols-2">
                  <div className="space-y-1">
                    <Label htmlFor="ai-max-batches-run">Max batches per run</Label>
                    <Input
                      id="ai-max-batches-run"
                      type="number"
                      min={1}
                      max={100}
                      value={form.max_batches_per_run}
                      onChange={(e) =>
                        setForm((prev) => ({
                          ...prev,
                          max_batches_per_run: Math.max(1, Number(e.target.value) || 1),
                        }))
                      }
                    />
                  </div>
                  <div className="space-y-1">
                    <Label htmlFor="ai-delay">Delay between requests (sec)</Label>
                    <Input
                      id="ai-delay"
                      type="number"
                      min={0}
                      max={300}
                      value={form.min_seconds_between_requests}
                      onChange={(e) =>
                        setForm((prev) => ({
                          ...prev,
                          min_seconds_between_requests: Math.max(0, Number(e.target.value) || 0),
                        }))
                      }
                    />
                  </div>
                  <div className="space-y-1">
                    <Label htmlFor="ai-min-match">Min approval match (%)</Label>
                    <Input
                      id="ai-min-match"
                      type="number"
                      min={0}
                      max={100}
                      value={form.approval_min_match_pct}
                      onChange={(e) =>
                        setForm((prev) => ({
                          ...prev,
                          approval_min_match_pct: Math.min(
                            100,
                            Math.max(0, Number(e.target.value) || 0),
                          ),
                        }))
                      }
                    />
                  </div>
                  <div className="space-y-1">
                    <Label htmlFor="ai-temp">Temperature</Label>
                    <Input
                      id="ai-temp"
                      type="number"
                      step={0.1}
                      min={0}
                      max={2}
                      value={form.temperature}
                      onChange={(e) =>
                        setForm((prev) => ({
                          ...prev,
                          temperature: Math.min(2, Math.max(0, Number(e.target.value) || 0)),
                        }))
                      }
                    />
                  </div>
                  <div className="space-y-1">
                    <Label htmlFor="ai-max-in">Max input tokens</Label>
                    <Input
                      id="ai-max-in"
                      type="number"
                      min={1024}
                      max={1000000}
                      value={form.max_input_tokens}
                      onChange={(e) =>
                        setForm((prev) => ({
                          ...prev,
                          max_input_tokens: Math.max(1024, Number(e.target.value) || 1024),
                        }))
                      }
                    />
                  </div>
                  <div className="space-y-1">
                    <Label htmlFor="ai-max-out">Max output tokens</Label>
                    <Input
                      id="ai-max-out"
                      type="number"
                      min={256}
                      max={65536}
                      value={form.max_output_tokens}
                      onChange={(e) =>
                        setForm((prev) => ({
                          ...prev,
                          max_output_tokens: Math.max(256, Number(e.target.value) || 256),
                        }))
                      }
                    />
                  </div>
                </div>
              ) : null}
            </div>

            <DialogFooter>
              <Button
                type="button"
                variant="outline"
                disabled={isSaving}
                onClick={() => setDialogOpen(false)}
              >
                Cancel
              </Button>
              <Button type="submit" variant="brand" disabled={isSaving}>
                {isSaving ? <Loader2 className="h-4 w-4 animate-spin" /> : null}
                {isSaving
                  ? "Saving…"
                  : editingModel
                    ? "Save changes"
                    : "Add model"}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      <ConfirmDialog
        open={deleteTarget !== null}
        onOpenChange={(open) => {
          if (!open) setDeleteTarget(null);
        }}
        title="Delete AI model?"
        description={
          deleteTarget
            ? `Remove ${deleteTarget.model_id} (priority #${deleteTarget.priority}) and its encrypted API key? Existing evaluation batch history for this model will also be removed.`
            : ""
        }
        confirmLabel="Delete model"
        destructive
        isPending={deleteMutation.isPending}
        onConfirm={() => void handleConfirmDelete()}
      />
    </>
  );
}
