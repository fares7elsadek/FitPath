import {
  AlertCircle,
  ArrowLeft,
  CheckCircle2,
  Loader2,
  Sparkles,
  Wrench,
} from "lucide-react";
import { useState, type FormEvent } from "react";
import { Link, useNavigate, useSearchParams } from "react-router-dom";
import { toast } from "sonner";

import { useCompaniesQuery } from "@/api/queries/companies";
import {
  useCreateSourceMutation,
  useDetectSourceMutation,
  useTriggerScanMutation,
} from "@/api/queries/sources";
import type { DetectedSource, ProviderKind } from "@/api/types";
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
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { toUiError } from "@/lib/errors";

type WizardMode = "detect" | "manual";

export function NewSourcePage() {
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const initialCompanyId = searchParams.get("companyId") || "";

  const companiesQuery = useCompaniesQuery({ page: 1, size: 100 });
  const detectSource = useDetectSourceMutation();
  const createSource = useCreateSourceMutation();
  const triggerScan = useTriggerScanMutation();

  const [mode, setMode] = useState<WizardMode>("detect");
  const [careersUrl, setCareersUrl] = useState("");
  const [detected, setDetected] = useState<DetectedSource | null>(null);
  const [detectError, setDetectError] = useState<string | null>(null);

  // Manual provider config
  const [providerKind, setProviderKind] = useState<ProviderKind>("greenhouse");
  const [boardToken, setBoardToken] = useState("");
  const [leverSite, setLeverSite] = useState("");
  const [leverRegion, setLeverRegion] = useState<"us" | "eu">("us");
  const [ashbyBoard, setAshbyBoard] = useState("");

  // Shared configuration
  const [displayName, setDisplayName] = useState("");
  const [companyId, setCompanyId] = useState(initialCompanyId);
  const [scanInterval, setScanInterval] = useState("360");
  const [enabled, setEnabled] = useState(true);
  const [scanImmediately, setScanImmediately] = useState(true);
  const [submitError, setSubmitError] = useState<string | null>(null);

  async function handleDetect(event: FormEvent) {
    event.preventDefault();
    const trimmed = careersUrl.trim();
    if (!trimmed) return;
    setDetectError(null);
    setSubmitError(null);
    setDetected(null);

    try {
      const result = await detectSource.mutateAsync(trimmed);
      setDetected(result);
      if (!displayName.trim()) {
        setDisplayName(result.suggested_name);
      }
    } catch (err) {
      const ui = toUiError(err);
      setDetectError(ui.message);
    }
  }

  function buildManualConfig(): Record<string, unknown> | null {
    if (providerKind === "greenhouse") {
      if (!boardToken.trim()) return null;
      return { board_token: boardToken.trim() };
    }
    if (providerKind === "lever") {
      if (!leverSite.trim()) return null;
      return { site: leverSite.trim(), region: leverRegion };
    }
    if (providerKind === "ashby") {
      if (!ashbyBoard.trim()) return null;
      return { board_name: ashbyBoard.trim() };
    }
    return null;
  }

  async function handleCreate(event: FormEvent) {
    event.preventDefault();
    setSubmitError(null);

    const parsedInterval = Number.parseInt(scanInterval, 10);
    if (Number.isNaN(parsedInterval) || parsedInterval < 15 || parsedInterval > 10080) {
      setSubmitError("Scan interval must be between 15 and 10,080 minutes.");
      return;
    }

    const basePayload = {
      display_name: displayName.trim() || null,
      company_id: companyId || null,
      enabled,
      scan_interval_minutes: parsedInterval,
      careers_url: careersUrl.trim() || null,
    };

    let payload;
    if (mode === "detect") {
      if (detected) {
        payload = {
          ...basePayload,
          provider_kind: detected.provider_kind,
          config: detected.config,
        };
      } else if (careersUrl.trim()) {
        payload = basePayload;
      } else {
        setSubmitError("Enter a careers URL or switch to Manual mode.");
        return;
      }
    } else {
      const cfg = buildManualConfig();
      if (!cfg) {
        setSubmitError("Fill in the required ATS board identifier.");
        return;
      }
      payload = {
        ...basePayload,
        provider_kind: providerKind,
        config: cfg,
      };
    }

    try {
      const created = await createSource.mutateAsync(payload);
      toast.success(`Added source "${created.display_name}"`);
      let scanTriggered = false;
      if (scanImmediately && created.enabled) {
        try {
          await triggerScan.mutateAsync(created.id);
          scanTriggered = true;
          toast.info("Initial scan enqueued");
        } catch {
          // Source was created; scan trigger failure shouldn't block navigation
        }
      }
      navigate(`/sources/${created.id}`, { state: { scanTriggered } });
    } catch (err) {
      const ui = toUiError(err);
      setSubmitError(ui.message);
    }
  }

  const companies = companiesQuery.data?.items ?? [];

  return (
    <div className="mx-auto max-w-2xl space-y-6">
      <div className="flex items-center gap-2 text-sm text-muted-foreground">
        <Link to="/sources" className="inline-flex items-center gap-1 hover:text-foreground">
          <ArrowLeft className="h-4 w-4" />
          Job Sources
        </Link>
      </div>

      <PageHeader
        title="Add Job Source"
        description="Paste a Greenhouse, Lever, or Ashby careers URL to auto-detect, or configure manually."
      />

      {/* Mode Switcher */}
      <div className="grid grid-cols-2 gap-2">
        <Button
          variant={mode === "detect" ? "default" : "outline"}
          onClick={() => {
            setMode("detect");
            setSubmitError(null);
          }}
        >
          <Sparkles className="h-4 w-4" />
          Auto-detect from URL
        </Button>
        <Button
          variant={mode === "manual" ? "default" : "outline"}
          onClick={() => {
            setMode("manual");
            setSubmitError(null);
          }}
        >
          <Wrench className="h-4 w-4" />
          Manual ATS config
        </Button>
      </div>

      {mode === "detect" ? (
        <Card>
          <CardHeader>
            <CardTitle>Step 1 — Detect ATS Provider</CardTitle>
            <CardDescription>
              Supports direct board URLs (`boards.greenhouse.io/stripe`, `jobs.lever.co/figma`,
              `jobs.ashbyhq.com/linear`) and company pages embedding them.
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            <form onSubmit={handleDetect} className="flex flex-col gap-2 sm:flex-row">
              <Input
                value={careersUrl}
                onChange={(e) => {
                  setCareersUrl(e.target.value);
                  setDetected(null);
                  setDetectError(null);
                }}
                placeholder="https://jobs.ashbyhq.com/linear"
                aria-label="Careers URL"
                className="flex-1"
              />
              <Button
                type="submit"
                disabled={detectSource.isPending || !careersUrl.trim()}
              >
                {detectSource.isPending ? (
                  <>
                    <Loader2 className="h-4 w-4 animate-spin" />
                    Detecting…
                  </>
                ) : (
                  "Detect ATS"
                )}
              </Button>
            </form>

            {detectError ? (
              <div
                role="alert"
                className="flex flex-col gap-2 rounded-md border border-amber-500/30 bg-amber-500/10 p-3 text-sm text-amber-600 dark:text-amber-400"
              >
                <div className="flex items-start gap-2">
                  <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
                  <span>{detectError}</span>
                </div>
                <div>
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={() => setMode("manual")}
                  >
                    Switch to manual configuration
                  </Button>
                </div>
              </div>
            ) : null}

            {detected ? (
              <div className="rounded-md border border-emerald-500/30 bg-emerald-500/10 p-4 text-sm">
                <div className="flex flex-wrap items-center gap-2 font-medium text-emerald-700 dark:text-emerald-300">
                  <CheckCircle2 className="h-4 w-4" />
                  <span>Detected supported ATS board</span>
                  <ProviderBadge kind={detected.provider_kind} />
                  <Badge variant="outline">{detected.confidence}</Badge>
                </div>
                <dl className="mt-3 grid grid-cols-2 gap-2 text-xs">
                  <div>
                    <dt className="text-muted-foreground">Provider key</dt>
                    <dd className="font-mono font-medium">{detected.provider_key}</dd>
                  </div>
                  <div>
                    <dt className="text-muted-foreground">Suggested name</dt>
                    <dd className="font-medium">{detected.suggested_name}</dd>
                  </div>
                </dl>
              </div>
            ) : null}
          </CardContent>
        </Card>
      ) : (
        <Card>
          <CardHeader>
            <CardTitle>Step 1 — Provider Configuration</CardTitle>
            <CardDescription>Choose an ATS provider and enter its public board slug.</CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            <div className="space-y-1.5">
              <Label htmlFor="manual-provider">ATS Provider</Label>
              <select
                id="manual-provider"
                value={providerKind}
                onChange={(e) => setProviderKind(e.target.value as ProviderKind)}
                className="flex h-9 w-full rounded-md border border-input bg-card px-3 text-sm focus:outline-none focus:ring-2 focus:ring-ring"
              >
                <option value="greenhouse">Greenhouse</option>
                <option value="lever">Lever</option>
                <option value="ashby">Ashby</option>
              </select>
            </div>

            {providerKind === "greenhouse" ? (
              <div className="space-y-1.5">
                <Label htmlFor="gh-token">Board token</Label>
                <Input
                  id="gh-token"
                  value={boardToken}
                  onChange={(e) => setBoardToken(e.target.value)}
                  placeholder="e.g. stripe"
                />
              </div>
            ) : null}

            {providerKind === "lever" ? (
              <div className="grid gap-4 sm:grid-cols-2">
                <div className="space-y-1.5">
                  <Label htmlFor="lever-site">Lever site</Label>
                  <Input
                    id="lever-site"
                    value={leverSite}
                    onChange={(e) => setLeverSite(e.target.value)}
                    placeholder="e.g. figma"
                  />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="lever-region">Region</Label>
                  <select
                    id="lever-region"
                    value={leverRegion}
                    onChange={(e) => setLeverRegion(e.target.value as "us" | "eu")}
                    className="flex h-9 w-full rounded-md border border-input bg-card px-3 text-sm focus:outline-none focus:ring-2 focus:ring-ring"
                  >
                    <option value="us">US (`api.lever.co`)</option>
                    <option value="eu">EU (`api.eu.lever.co`)</option>
                  </select>
                </div>
              </div>
            ) : null}

            {providerKind === "ashby" ? (
              <div className="space-y-1.5">
                <Label htmlFor="ashby-board">Board name</Label>
                <Input
                  id="ashby-board"
                  value={ashbyBoard}
                  onChange={(e) => setAshbyBoard(e.target.value)}
                  placeholder="e.g. linear"
                />
              </div>
            ) : null}

            <div className="space-y-1.5">
              <Label htmlFor="manual-careers-url">Careers URL (optional)</Label>
              <Input
                id="manual-careers-url"
                value={careersUrl}
                onChange={(e) => setCareersUrl(e.target.value)}
                placeholder="https://company.com/careers"
              />
            </div>
          </CardContent>
        </Card>
      )}

      {/* Step 2: Source Metadata & Save */}
      <Card>
        <CardHeader>
          <CardTitle>Step 2 — Schedule & Company Link</CardTitle>
          <CardDescription>
            Leave Company on auto-create to automatically create and link the company record.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <form onSubmit={handleCreate} className="space-y-4">
            {submitError ? (
              <div
                role="alert"
                className="flex items-start gap-2 rounded-md border border-red-500/30 bg-red-500/10 p-3 text-sm text-red-600 dark:text-red-400"
              >
                <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
                <span>{submitError}</span>
              </div>
            ) : null}

            <div className="grid gap-4 sm:grid-cols-2">
              <div className="space-y-1.5">
                <Label htmlFor="source-display-name">Display name (optional)</Label>
                <Input
                  id="source-display-name"
                  value={displayName}
                  onChange={(e) => setDisplayName(e.target.value)}
                  placeholder="e.g. Stripe Engineering"
                />
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="source-interval">Scan interval (minutes, 15–10080)</Label>
                <Input
                  id="source-interval"
                  type="number"
                  min={15}
                  max={10080}
                  value={scanInterval}
                  onChange={(e) => setScanInterval(e.target.value)}
                />
              </div>
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="source-company">Company</Label>
              <select
                id="source-company"
                value={companyId}
                onChange={(e) => setCompanyId(e.target.value)}
                className="flex h-9 w-full rounded-md border border-input bg-card px-3 text-sm focus:outline-none focus:ring-2 focus:ring-ring"
              >
                <option value="">Auto-create from source name</option>
                {companies.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </select>
            </div>

            <div className="flex flex-col gap-3 rounded-md border border-border p-3 sm:flex-row sm:items-center sm:justify-between">
              <div className="flex items-center gap-3">
                <Switch id="source-enabled" checked={enabled} onCheckedChange={setEnabled} />
                <Label htmlFor="source-enabled" className="cursor-pointer">
                  Enabled for periodic scanning
                </Label>
              </div>
              <div className="flex items-center gap-3">
                <Switch
                  id="scan-now-after"
                  checked={scanImmediately}
                  onCheckedChange={setScanImmediately}
                  disabled={!enabled}
                />
                <Label htmlFor="scan-now-after" className="cursor-pointer">
                  Enqueue initial scan right away
                </Label>
              </div>
            </div>

            <div className="flex justify-end gap-2">
              <Button asChild variant="outline">
                <Link to="/sources">Cancel</Link>
              </Button>
              <Button type="submit" disabled={createSource.isPending}>
                {createSource.isPending ? (
                  <>
                    <Loader2 className="h-4 w-4 animate-spin" />
                    Adding source…
                  </>
                ) : (
                  "Create source"
                )}
              </Button>
            </div>
          </form>
        </CardContent>
      </Card>
    </div>
  );
}
