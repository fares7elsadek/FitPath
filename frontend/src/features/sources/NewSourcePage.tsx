import {
  AlertCircle,
  ArrowUpRight,
  CheckCircle2,
  ListPlus,
  Loader2,
  Radar,
  Wrench,
  XCircle,
} from "lucide-react";
import { useEffect, useMemo, useState, type FormEvent } from "react";
import { Link, useNavigate, useSearchParams } from "react-router-dom";
import { toast } from "sonner";

import { useCompaniesQuery } from "@/api/queries/companies";
import {
  useBulkCreateSourcesMutation,
  useCreateSourceMutation,
  useDetectSourceMutation,
  useSupportedProvidersQuery,
  useTriggerScanMutation,
} from "@/api/queries/sources";
import type { BulkCreateSourcesResponse, DetectedSource, SupportedProvider } from "@/api/types";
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
import { Select } from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";
import { Textarea } from "@/components/ui/textarea";
import { toUiError } from "@/lib/errors";
import {
  ATS_PROVIDER_OPTIONS,
  NATIVE_PROVIDER_KINDS,
  parseBulkUrls,
  SCAN_INTERVAL_PRESETS,
  type AtsProviderKind,
} from "@/lib/providers";

type WizardMode = "detect" | "bulk" | "manual";
type TeamtailorTargetMode = "slug" | "feed_url";

function resolveInitialMode(param: string | null): WizardMode {
  if (param === "bulk" || param === "manual" || param === "detect") {
    return param;
  }
  return "detect";
}

export function NewSourcePage() {
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const initialCompanyId = searchParams.get("companyId") || "";

  const modeParam = searchParams.get("mode");
  const [mode, setMode] = useState<WizardMode>(() => resolveInitialMode(modeParam));

  const companiesQuery = useCompaniesQuery(
    { page: 1, size: 100 },
    { enabled: mode !== "bulk" },
  );
  const supportedProvidersQuery = useSupportedProvidersQuery();
  const detectSource = useDetectSourceMutation();
  const createSource = useCreateSourceMutation();
  const bulkCreateSources = useBulkCreateSourcesMutation();
  const triggerScan = useTriggerScanMutation();

  useEffect(() => {
    setMode(resolveInitialMode(modeParam));
  }, [modeParam]);
  const [careersUrl, setCareersUrl] = useState("");
  const [detected, setDetected] = useState<DetectedSource | null>(null);
  const [detectError, setDetectError] = useState<string | null>(null);

  // Bulk import state
  const [bulkUrlsText, setBulkUrlsText] = useState("");
  const [bulkResult, setBulkResult] = useState<BulkCreateSourcesResponse | null>(null);
  const [bulkError, setBulkError] = useState<string | null>(null);

  // Manual provider config
  const [providerKind, setProviderKind] = useState<AtsProviderKind>("greenhouse");
  const [boardToken, setBoardToken] = useState("");
  const [leverSite, setLeverSite] = useState("");
  const [leverRegion, setLeverRegion] = useState<"us" | "eu">("us");
  const [ashbyBoard, setAshbyBoard] = useState("");
  const [workableSlug, setWorkableSlug] = useState("");
  const [recruiteeSubdomain, setRecruiteeSubdomain] = useState("");
  const [recruiteeDepartment, setRecruiteeDepartment] = useState("");
  const [recruiteeTag, setRecruiteeTag] = useState("");
  const [teamtailorMode, setTeamtailorMode] = useState<TeamtailorTargetMode>("slug");
  const [teamtailorSlug, setTeamtailorSlug] = useState("");
  const [teamtailorFeedUrl, setTeamtailorFeedUrl] = useState("");
  const [srCompanyId, setSrCompanyId] = useState("");
  const [srFetchDetails, setSrFetchDetails] = useState(true);
  const [personioSlug, setPersonioSlug] = useState("");
  const [personioDomain, setPersonioDomain] = useState<"de" | "com">("de");
  const [personioLanguage, setPersonioLanguage] = useState("");
  // Generic manual config state for ats-scrapers-backed providers
  const [genericTarget, setGenericTarget] = useState("");
  const [genericOptions, setGenericOptions] = useState<Record<string, string>>({});
  const [genericIncludeDescriptions, setGenericIncludeDescriptions] = useState(true);

  const supportedProviders: SupportedProvider[] = useMemo(
    () => supportedProvidersQuery.data?.items ?? [],
    [supportedProvidersQuery.data],
  );
  const selectedProviderMeta = useMemo(
    () => supportedProviders.find((p) => p.provider_kind === providerKind) ?? null,
    [supportedProviders, providerKind],
  );
  const nativeOptions = useMemo(() => {
    const fromApi = supportedProviders.filter((p) => p.implementation === "native");
    if (fromApi.length > 0) {
      return fromApi.map((p) => ({ value: p.provider_kind, label: p.display_name }));
    }
    return ATS_PROVIDER_OPTIONS.filter((opt) => NATIVE_PROVIDER_KINDS.has(opt.value));
  }, [supportedProviders]);

  const extendedAtsOptions = useMemo(() => {
    const fromApi = supportedProviders.filter(
      (p) => p.implementation === "ats_scrapers" && (p.category ?? "ats") === "ats",
    );
    if (fromApi.length > 0) {
      return fromApi.map((p) => ({ value: p.provider_kind, label: p.display_name }));
    }
    return ATS_PROVIDER_OPTIONS.filter((opt) => !NATIVE_PROVIDER_KINDS.has(opt.value));
  }, [supportedProviders]);

  const companySiteOptions = useMemo(
    () =>
      supportedProviders
        .filter((p) => p.category === "company_site")
        .map((p) => ({ value: p.provider_kind, label: p.display_name })),
    [supportedProviders],
  );

  const govBoardOptions = useMemo(
    () =>
      supportedProviders
        .filter((p) => p.category === "gov_board")
        .map((p) => ({ value: p.provider_kind, label: p.display_name })),
    [supportedProviders],
  );

  const jobBoardOptions = useMemo(
    () =>
      supportedProviders
        .filter((p) => p.category === "job_board")
        .map((p) => ({ value: p.provider_kind, label: p.display_name })),
    [supportedProviders],
  );

  // Shared configuration
  const [displayName, setDisplayName] = useState("");
  const [companyId, setCompanyId] = useState(initialCompanyId);
  const [scanInterval, setScanInterval] = useState("360");
  const [enabled, setEnabled] = useState(true);
  const [scanImmediately, setScanImmediately] = useState(true);
  const [submitError, setSubmitError] = useState<string | null>(null);

  const parsedBulkUrls = useMemo(() => parseBulkUrls(bulkUrlsText), [bulkUrlsText]);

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

  async function handleBulkImport(event: FormEvent) {
    event.preventDefault();
    setBulkError(null);

    if (parsedBulkUrls.length === 0) {
      setBulkError("Paste at least one careers page URL (one per line).");
      return;
    }
    if (parsedBulkUrls.length > 100) {
      setBulkError("Import at most 100 URLs at a time.");
      return;
    }

    const parsedInterval = Number.parseInt(scanInterval, 10);
    if (Number.isNaN(parsedInterval) || parsedInterval < 15 || parsedInterval > 10080) {
      setBulkError("Scan interval must be between 15 and 10,080 minutes.");
      return;
    }

    try {
      const res = await bulkCreateSources.mutateAsync({
        urls: parsedBulkUrls,
        scan_interval_minutes: parsedInterval,
        enabled,
        enqueue_initial_scan: scanImmediately && enabled,
      });
      setBulkResult(res);
      if (res.created > 0) {
        toast.success(
          `Imported ${res.created} job source${res.created === 1 ? "" : "s"}${
            res.scans_enqueued > 0 ? ` (${res.scans_enqueued} scans queued)` : ""
          }`,
        );
      } else if (res.duplicates > 0 && res.failed === 0) {
        toast.info("All detected sources were already registered.");
      } else {
        toast.warning("No new job sources could be imported. Review the per-URL results below.");
      }
    } catch (err) {
      setBulkError(toUiError(err).message);
    }
  }

  function buildManualConfig(): Record<string, unknown> | null {
    switch (providerKind) {
      case "greenhouse":
        if (!boardToken.trim()) return null;
        return { board_token: boardToken.trim() };
      case "lever":
        if (!leverSite.trim()) return null;
        return { site: leverSite.trim(), region: leverRegion };
      case "ashby":
        if (!ashbyBoard.trim()) return null;
        return { board_name: ashbyBoard.trim() };
      case "workable":
        if (!workableSlug.trim()) return null;
        return { account_slug: workableSlug.trim() };
      case "recruitee": {
        if (!recruiteeSubdomain.trim()) return null;
        const cfg: Record<string, unknown> = { subdomain: recruiteeSubdomain.trim() };
        if (recruiteeDepartment.trim()) cfg.department = recruiteeDepartment.trim();
        if (recruiteeTag.trim()) cfg.tag = recruiteeTag.trim();
        return cfg;
      }
      case "teamtailor":
        if (teamtailorMode === "feed_url") {
          if (!teamtailorFeedUrl.trim()) return null;
          return { feed_url: teamtailorFeedUrl.trim() };
        }
        if (!teamtailorSlug.trim()) return null;
        return { company_slug: teamtailorSlug.trim() };
      case "smartrecruiters":
        if (!srCompanyId.trim()) return null;
        return { company_identifier: srCompanyId.trim(), fetch_details: srFetchDetails };
      case "personio": {
        if (!personioSlug.trim()) return null;
        const cfg: Record<string, unknown> = {
          company_slug: personioSlug.trim(),
          domain: personioDomain,
        };
        if (personioLanguage.trim()) cfg.language = personioLanguage.trim();
        return cfg;
      }
      default: {
        if (NATIVE_PROVIDER_KINDS.has(providerKind)) return null;
        const fields = selectedProviderMeta?.config_fields ?? [];
        const targetField = fields.find((f) => f.name === "target");
        const isSingleSource = selectedProviderMeta?.input_mode === "none";
        const targetRequired = !isSingleSource && (targetField?.required ?? true);
        if (targetRequired && !genericTarget.trim()) return null;

        const options: Record<string, unknown> = {};
        for (const field of fields) {
          if (field.name === "target") continue;
          const raw = (genericOptions[field.name] ?? "").trim();
          if (!raw) continue;
          if (field.field_type === "integer") {
            const parsed = Number.parseInt(raw, 10);
            if (Number.isNaN(parsed)) return null;
            options[field.name] = parsed;
          } else if (field.field_type === "boolean") {
            options[field.name] = raw.toLowerCase() === "true";
          } else {
            options[field.name] = raw;
          }
        }
        const cfg: Record<string, unknown> = {
          options,
          include_descriptions: genericIncludeDescriptions,
        };
        if (!isSingleSource && genericTarget.trim()) {
          cfg.target = genericTarget.trim();
        }
        return cfg;
      }
    }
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
        setSubmitError("Fill in the required ATS board identifier or feed URL.");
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
    <div className="mx-auto max-w-3xl space-y-6">
      <PageHeader
        backTo="/sources"
        backLabel="Job Sources"
        title="Add Job Source"
        description="Auto-detect a careers URL, bulk-import multiple pages, or configure an ATS manually"
      />

      {/* Mode Switcher — recessed architectural control bar */}
      <div
        role="group"
        aria-label="Source creation mode"
        className="grid grid-cols-1 gap-1 rounded-[12px] border border-border bg-surface-subtle/75 p-1 sm:grid-cols-3"
      >
        <button
          type="button"
          aria-pressed={mode === "detect"}
          onClick={() => {
            setMode("detect");
            setSubmitError(null);
          }}
          className={
            mode === "detect"
              ? "fp-nav-active inline-flex min-h-10 sm:min-h-0 sm:h-9 items-center justify-center gap-2 rounded-[8px] border border-border px-3 text-sm font-medium text-foreground transition-colors duration-150 cursor-pointer"
              : "inline-flex min-h-10 sm:min-h-0 sm:h-9 items-center justify-center gap-2 rounded-[8px] border border-transparent px-3 text-sm font-normal text-muted-foreground transition-colors duration-150 hover:text-foreground cursor-pointer"
          }
        >
          <Radar className={mode === "detect" ? "h-4 w-4 text-brand" : "h-4 w-4"} strokeWidth={1.5} />
          Auto-detect URL
        </button>
        <button
          type="button"
          aria-pressed={mode === "bulk"}
          onClick={() => {
            setMode("bulk");
            setBulkError(null);
          }}
          className={
            mode === "bulk"
              ? "fp-nav-active inline-flex min-h-10 sm:min-h-0 sm:h-9 items-center justify-center gap-2 rounded-[8px] border border-border px-3 text-sm font-medium text-foreground transition-colors duration-150 cursor-pointer"
              : "inline-flex min-h-10 sm:min-h-0 sm:h-9 items-center justify-center gap-2 rounded-[8px] border border-transparent px-3 text-sm font-normal text-muted-foreground transition-colors duration-150 hover:text-foreground cursor-pointer"
          }
        >
          <ListPlus className={mode === "bulk" ? "h-4 w-4 text-brand" : "h-4 w-4"} strokeWidth={1.5} />
          Bulk import URLs
        </button>
        <button
          type="button"
          aria-pressed={mode === "manual"}
          onClick={() => {
            setMode("manual");
            setSubmitError(null);
          }}
          className={
            mode === "manual"
              ? "fp-nav-active inline-flex min-h-10 sm:min-h-0 sm:h-9 items-center justify-center gap-2 rounded-[8px] border border-border px-3 text-sm font-medium text-foreground transition-colors duration-150 cursor-pointer"
              : "inline-flex min-h-10 sm:min-h-0 sm:h-9 items-center justify-center gap-2 rounded-[8px] border border-transparent px-3 text-sm font-normal text-muted-foreground transition-colors duration-150 hover:text-foreground cursor-pointer"
          }
        >
          <Wrench className={mode === "manual" ? "h-4 w-4 text-brand" : "h-4 w-4"} strokeWidth={1.5} />
          Manual ATS config
        </button>
      </div>

      {mode === "bulk" ? (
        <>
          <Card>
            <CardHeader>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <CardTitle>Bulk Import Career Pages</CardTitle>
                  <CardDescription className="mt-1">
                    Paste up to 100 company career pages or ATS board URLs (one per line). FitPath
                    will automatically detect each ATS provider, create missing companies, and apply
                    your periodic scan schedule.
                  </CardDescription>
                </div>
                {parsedBulkUrls.length > 0 ? (
                  <Badge variant={parsedBulkUrls.length > 100 ? "danger" : "secondary"}>
                    {parsedBulkUrls.length} URL{parsedBulkUrls.length === 1 ? "" : "s"}
                  </Badge>
                ) : null}
              </div>
            </CardHeader>
            <CardContent>
              <form onSubmit={handleBulkImport} className="space-y-5">
                {bulkError ? (
                  <div
                    role="alert"
                    className="flex items-start gap-2 rounded-lg border border-status-danger-border bg-status-danger-bg p-3 text-sm text-status-danger"
                  >
                    <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
                    <span>{bulkError}</span>
                  </div>
                ) : null}

                <div className="space-y-1.5">
                  <Label htmlFor="bulk-urls">Career page URLs (one per line)</Label>
                  <Textarea
                    id="bulk-urls"
                    rows={7}
                    value={bulkUrlsText}
                    onChange={(e) => {
                      setBulkUrlsText(e.target.value);
                      setBulkError(null);
                    }}
                    placeholder={
                      "https://boards.greenhouse.io/stripe\nhttps://apply.workable.com/acme-cloud\nhttps://nordictech.recruitee.com/\nhttps://company.com/careers"
                    }
                    className="font-mono text-xs leading-relaxed"
                  />
                  <p className="text-xs text-muted-foreground">
                    Supports 140+ ATS platforms, direct company career sites (Apple, Uber, Amazon,
                    Google, Shopify, TikTok, and more), public &amp; job boards, and career pages
                    embedding them.
                  </p>
                </div>

                {/* Periodic scan schedule */}
                <div className="space-y-2.5">
                  <Label htmlFor="bulk-scan-interval">Periodic scan schedule</Label>
                  <div className="flex flex-wrap gap-1.5">
                    {SCAN_INTERVAL_PRESETS.map((preset) => (
                      <Button
                        key={preset.minutes}
                        type="button"
                        size="sm"
                        variant={scanInterval === String(preset.minutes) ? "default" : "outline"}
                        onClick={() => setScanInterval(String(preset.minutes))}
                      >
                        {preset.label}
                      </Button>
                    ))}
                  </div>
                  <div className="max-w-xs space-y-1 pt-1">
                    <Label htmlFor="bulk-scan-interval" className="text-xs text-muted-foreground">
                      Or custom interval (minutes, 15–10080)
                    </Label>
                    <Input
                      id="bulk-scan-interval"
                      type="number"
                      min={15}
                      max={10080}
                      value={scanInterval}
                      onChange={(e) => setScanInterval(e.target.value)}
                    />
                  </div>
                </div>

                <div className="flex flex-col gap-3 rounded-xl border border-border/80 bg-surface-subtle/40 p-3.5 sm:flex-row sm:items-center sm:justify-between">
                  <div className="flex items-center gap-3">
                    <Switch
                      id="bulk-enabled"
                      checked={enabled}
                      onCheckedChange={setEnabled}
                    />
                    <Label htmlFor="bulk-enabled" className="cursor-pointer">
                      Enabled for periodic scanning
                    </Label>
                  </div>
                  <div className="flex items-center gap-3">
                    <Switch
                      id="bulk-scan-now"
                      checked={scanImmediately}
                      onCheckedChange={setScanImmediately}
                      disabled={!enabled}
                    />
                    <Label htmlFor="bulk-scan-now" className="cursor-pointer">
                      Enqueue initial scan right away
                    </Label>
                  </div>
                </div>

                <div className="flex flex-col-reverse gap-2 pt-1 sm:flex-row sm:justify-end">
                  <Button asChild variant="outline">
                    <Link to="/sources">Cancel</Link>
                  </Button>
                  <Button
                    type="submit"
                    variant="brand"
                    disabled={bulkCreateSources.isPending || parsedBulkUrls.length === 0}
                  >
                    {bulkCreateSources.isPending ? (
                      <>
                        <Loader2 className="h-4 w-4 animate-spin" />
                        Detecting &amp; importing…
                      </>
                    ) : (
                      `Detect & import ${parsedBulkUrls.length || ""} source${
                        parsedBulkUrls.length === 1 ? "" : "s"
                      }`
                    )}
                  </Button>
                </div>
              </form>
            </CardContent>
          </Card>

          {bulkResult ? (
            <Card>
              <CardHeader>
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <CardTitle>Import Summary</CardTitle>
                    <CardDescription>
                      Processed {bulkResult.total} URL{bulkResult.total === 1 ? "" : "s"}.
                    </CardDescription>
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    <Badge variant="success">{bulkResult.created} created</Badge>
                    <Badge variant="muted">{bulkResult.duplicates} duplicate</Badge>
                    <Badge variant={bulkResult.failed > 0 ? "danger" : "outline"}>
                      {bulkResult.failed} failed
                    </Badge>
                    {bulkResult.scans_enqueued > 0 ? (
                      <Badge variant="info">{bulkResult.scans_enqueued} scans queued</Badge>
                    ) : null}
                  </div>
                </div>
              </CardHeader>
              <CardContent className="space-y-3">
                <div className="divide-y divide-border/80 rounded-lg border border-border/80">
                  {bulkResult.results.map((item, idx) => (
                    <div
                      key={`${item.url}-${idx}`}
                      className="flex flex-col gap-2 p-3 text-sm sm:flex-row sm:items-start sm:justify-between"
                    >
                      <div className="min-w-0 space-y-1">
                        <div className="flex flex-wrap items-center gap-1.5">
                          {item.status === "created" ? (
                            <Badge variant="success">
                              <CheckCircle2 className="h-3 w-3" />
                              Created
                            </Badge>
                          ) : item.status === "duplicate" ? (
                            <Badge variant="muted">Duplicate</Badge>
                          ) : (
                            <Badge variant="danger">
                              <XCircle className="h-3 w-3" />
                              Failed
                            </Badge>
                          )}
                          {item.provider_kind ? (
                            <ProviderBadge kind={item.provider_kind} />
                          ) : null}
                          {item.display_name ? (
                            <span className="font-medium text-foreground">{item.display_name}</span>
                          ) : null}
                        </div>
                        <p className="break-all font-mono text-xs text-muted-foreground">
                          {item.url}
                        </p>
                        {item.error ? (
                          <p className="text-xs text-status-danger">{item.error}</p>
                        ) : null}
                      </div>
                      {item.source_id ? (
                        <Button
                          asChild
                          variant="outline"
                          size="sm"
                          className="shrink-0 self-start"
                        >
                          <Link to={`/sources/${item.source_id}`}>
                            Open
                            <ArrowUpRight className="h-3.5 w-3.5" />
                          </Link>
                        </Button>
                      ) : null}
                    </div>
                  ))}
                </div>

                <div className="flex flex-col-reverse gap-2 pt-1 sm:flex-row sm:justify-end">
                  <Button
                    type="button"
                    variant="outline"
                    onClick={() => {
                      setBulkUrlsText("");
                      setBulkResult(null);
                    }}
                  >
                    Import more URLs
                  </Button>
                  <Button asChild>
                    <Link to="/sources">View all job sources</Link>
                  </Button>
                </div>
              </CardContent>
            </Card>
          ) : null}
        </>
      ) : (
        <>
          {mode === "detect" ? (
            <Card>
              <CardHeader>
                <CardTitle>Step 1 — Detect ATS Provider</CardTitle>
                <CardDescription className="break-words">
                  Supports 140+ ATS platforms (Greenhouse, Lever, Ashby, Workday{" "}
                  <code className="font-mono text-xs">acme.wd5.myworkdayjobs.com/External</code>,
                  BambooHR, Comeet, Oracle, iCIMS, Rippling, and more), direct company sites (Apple,
                  Uber, Amazon, Google, Shopify), and job boards.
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
                  <Button type="submit" disabled={detectSource.isPending || !careersUrl.trim()}>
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
                    className="flex flex-col gap-2.5 rounded-lg border border-status-warning-border bg-status-warning-bg p-3.5 text-sm text-status-warning"
                  >
                    <div className="flex items-start gap-2">
                      <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
                      <span>{detectError}</span>
                    </div>
                    <div>
                      <Button size="sm" variant="outline" onClick={() => setMode("manual")}>
                        Switch to manual configuration
                      </Button>
                    </div>
                  </div>
                ) : null}

                {detected ? (
                  <div className="rounded-lg border border-status-success-border bg-status-success-bg p-4 text-sm">
                    <div className="flex flex-wrap items-center gap-2 font-medium text-status-success">
                      <CheckCircle2 className="h-4 w-4 shrink-0" />
                      <span>Detected supported ATS board</span>
                      <ProviderBadge kind={detected.provider_kind} />
                      <Badge variant="outline">{detected.confidence}</Badge>
                    </div>
                    <dl className="mt-3 grid grid-cols-1 gap-2 text-xs sm:grid-cols-2">
                      <div>
                        <dt className="text-muted-foreground">Provider key</dt>
                        <dd className="break-all font-mono font-medium text-foreground">
                          {detected.provider_key}
                        </dd>
                      </div>
                      <div>
                        <dt className="text-muted-foreground">Suggested name</dt>
                        <dd className="font-medium text-foreground">{detected.suggested_name}</dd>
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
                <CardDescription>
                  Choose an ATS provider and enter its public company identifier or feed URL.
                </CardDescription>
              </CardHeader>
              <CardContent className="space-y-4">
                <div className="space-y-1.5">
                  <Label htmlFor="manual-provider">ATS Provider</Label>
                  <Select
                    id="manual-provider"
                    value={providerKind}
                    onChange={(e) => {
                      setProviderKind(e.target.value as AtsProviderKind);
                      setGenericTarget("");
                      setGenericOptions({});
                      setGenericIncludeDescriptions(true);
                      setSubmitError(null);
                    }}
                    wrapperClassName="w-full"
                  >
                    <optgroup label="Built-in Providers">
                      {nativeOptions.map((opt) => (
                        <option key={opt.value} value={opt.value}>
                          {opt.label}
                        </option>
                      ))}
                    </optgroup>
                    {extendedAtsOptions.length > 0 ? (
                      <optgroup label="Extended ATS Providers">
                        {extendedAtsOptions.map((opt) => (
                          <option key={opt.value} value={opt.value}>
                            {opt.label}
                          </option>
                        ))}
                      </optgroup>
                    ) : null}
                    {companySiteOptions.length > 0 ? (
                      <optgroup label="Company Career Sites">
                        {companySiteOptions.map((opt) => (
                          <option key={opt.value} value={opt.value}>
                            {opt.label}
                          </option>
                        ))}
                      </optgroup>
                    ) : null}
                    {govBoardOptions.length > 0 ? (
                      <optgroup label="Government & Public Boards">
                        {govBoardOptions.map((opt) => (
                          <option key={opt.value} value={opt.value}>
                            {opt.label}
                          </option>
                        ))}
                      </optgroup>
                    ) : null}
                    {jobBoardOptions.length > 0 ? (
                      <optgroup label="Job Boards & Marketplaces">
                        {jobBoardOptions.map((opt) => (
                          <option key={opt.value} value={opt.value}>
                            {opt.label}
                          </option>
                        ))}
                      </optgroup>
                    ) : null}
                  </Select>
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
                      <Select
                        id="lever-region"
                        value={leverRegion}
                        onChange={(e) => setLeverRegion(e.target.value as "us" | "eu")}
                        wrapperClassName="w-full"
                      >
                        <option value="us">US (api.lever.co)</option>
                        <option value="eu">EU (api.eu.lever.co)</option>
                      </Select>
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

                {providerKind === "workable" ? (
                  <div className="space-y-1.5">
                    <Label htmlFor="workable-slug">Account slug</Label>
                    <Input
                      id="workable-slug"
                      value={workableSlug}
                      onChange={(e) => setWorkableSlug(e.target.value)}
                      placeholder="e.g. acme-cloud"
                    />
                    <p className="text-xs text-muted-foreground">
                      Found in{" "}
                      <code className="font-mono">apply.workable.com/&lt;account_slug&gt;</code>.
                    </p>
                  </div>
                ) : null}

                {providerKind === "recruitee" ? (
                  <div className="space-y-4">
                    <div className="space-y-1.5">
                      <Label htmlFor="recruitee-subdomain">Company subdomain</Label>
                      <Input
                        id="recruitee-subdomain"
                        value={recruiteeSubdomain}
                        onChange={(e) => setRecruiteeSubdomain(e.target.value)}
                        placeholder="e.g. nordictech"
                      />
                      <p className="text-xs text-muted-foreground">
                        Uses{" "}
                        <code className="font-mono">
                          https://&lt;subdomain&gt;.recruitee.com/api/offers/
                        </code>
                        .
                      </p>
                    </div>
                    <div className="grid gap-4 sm:grid-cols-2">
                      <div className="space-y-1.5">
                        <Label htmlFor="recruitee-dept">Department filter (optional)</Label>
                        <Input
                          id="recruitee-dept"
                          value={recruiteeDepartment}
                          onChange={(e) => setRecruiteeDepartment(e.target.value)}
                          placeholder="e.g. Engineering"
                        />
                      </div>
                      <div className="space-y-1.5">
                        <Label htmlFor="recruitee-tag">Tag filter (optional)</Label>
                        <Input
                          id="recruitee-tag"
                          value={recruiteeTag}
                          onChange={(e) => setRecruiteeTag(e.target.value)}
                          placeholder="e.g. backend"
                        />
                      </div>
                    </div>
                  </div>
                ) : null}

                {providerKind === "teamtailor" ? (
                  <div className="space-y-3">
                    <div className="grid grid-cols-2 gap-2">
                      <Button
                        type="button"
                        size="sm"
                        variant={teamtailorMode === "slug" ? "default" : "outline"}
                        onClick={() => setTeamtailorMode("slug")}
                      >
                        Teamtailor subdomain
                      </Button>
                      <Button
                        type="button"
                        size="sm"
                        variant={teamtailorMode === "feed_url" ? "default" : "outline"}
                        onClick={() => setTeamtailorMode("feed_url")}
                      >
                        Custom RSS feed URL
                      </Button>
                    </div>

                    {teamtailorMode === "slug" ? (
                      <div className="space-y-1.5">
                        <Label htmlFor="teamtailor-slug">Company slug</Label>
                        <Input
                          id="teamtailor-slug"
                          value={teamtailorSlug}
                          onChange={(e) => setTeamtailorSlug(e.target.value)}
                          placeholder="e.g. fjord"
                        />
                        <p className="text-xs text-muted-foreground">
                          Fetches{" "}
                          <code className="font-mono">
                            https://&lt;company_slug&gt;.teamtailor.com/jobs.rss
                          </code>
                          .
                        </p>
                      </div>
                    ) : (
                      <div className="space-y-1.5">
                        <Label htmlFor="teamtailor-feed-url">RSS feed URL</Label>
                        <Input
                          id="teamtailor-feed-url"
                          value={teamtailorFeedUrl}
                          onChange={(e) => setTeamtailorFeedUrl(e.target.value)}
                          placeholder="https://careers.company.com/jobs.rss"
                        />
                        <p className="text-xs text-muted-foreground">
                          Use this when the company hosts Teamtailor on a custom careers domain.
                        </p>
                      </div>
                    )}
                  </div>
                ) : null}

                {providerKind === "smartrecruiters" ? (
                  <div className="space-y-4">
                    <div className="space-y-1.5">
                      <Label htmlFor="sr-company-id">Company identifier</Label>
                      <Input
                        id="sr-company-id"
                        value={srCompanyId}
                        onChange={(e) => setSrCompanyId(e.target.value)}
                        placeholder="e.g. GlobalRetail"
                      />
                      <p className="text-xs text-muted-foreground">
                        Found in{" "}
                        <code className="font-mono">
                          careers.smartrecruiters.com/&lt;company_identifier&gt;
                        </code>
                        .
                      </p>
                    </div>
                    <div className="flex items-center gap-3 rounded-lg border border-border/80 bg-surface-subtle/40 p-3">
                      <Switch
                        id="sr-fetch-details"
                        checked={srFetchDetails}
                        onCheckedChange={setSrFetchDetails}
                      />
                      <Label htmlFor="sr-fetch-details" className="cursor-pointer text-sm">
                        Fetch full job descriptions per posting
                      </Label>
                    </div>
                  </div>
                ) : null}

                {providerKind === "personio" ? (
                  <div className="space-y-4">
                    <div className="grid gap-4 sm:grid-cols-2">
                      <div className="space-y-1.5">
                        <Label htmlFor="personio-slug">Company slug</Label>
                        <Input
                          id="personio-slug"
                          value={personioSlug}
                          onChange={(e) => setPersonioSlug(e.target.value)}
                          placeholder="e.g. alpentech"
                        />
                      </div>
                      <div className="space-y-1.5">
                        <Label htmlFor="personio-domain">Domain</Label>
                        <Select
                          id="personio-domain"
                          value={personioDomain}
                          onChange={(e) => setPersonioDomain(e.target.value as "de" | "com")}
                          wrapperClassName="w-full"
                        >
                          <option value="de">.jobs.personio.de</option>
                          <option value="com">.jobs.personio.com</option>
                        </Select>
                      </div>
                    </div>
                    <div className="space-y-1.5">
                      <Label htmlFor="personio-lang">Language code (optional)</Label>
                      <Input
                        id="personio-lang"
                        value={personioLanguage}
                        onChange={(e) => setPersonioLanguage(e.target.value)}
                        placeholder="e.g. en or de"
                      />
                      <p className="text-xs text-muted-foreground">
                        Requires the employer&apos;s public Personio XML career feed to be enabled.
                      </p>
                    </div>
                  </div>
                ) : null}

                {!NATIVE_PROVIDER_KINDS.has(providerKind) ? (
                  <div className="space-y-4">
                    {(() => {
                      const configFields = selectedProviderMeta?.config_fields ?? [];
                      const isSingleSource = selectedProviderMeta?.input_mode === "none";
                      const targetField = configFields.find((f) => f.name === "target");
                      const extraFields = configFields.filter((f) => f.name !== "target");
                      return (
                        <>
                          {isSingleSource ? (
                            <p className="rounded-lg border border-border/80 bg-surface-subtle/40 p-3 text-xs text-muted-foreground">
                              Single-source scraper — fetches all public openings automatically. No
                              company slug or board URL is required.
                            </p>
                          ) : (
                            <div className="space-y-1.5">
                              <Label htmlFor="generic-ats-target">
                                {targetField?.label ?? "Board slug or URL"}
                              </Label>
                              <Input
                                id="generic-ats-target"
                                type={targetField?.field_type === "url" ? "url" : "text"}
                                value={genericTarget}
                                onChange={(e) => setGenericTarget(e.target.value)}
                                placeholder={
                                  targetField?.placeholder ?? "e.g. acme or https://..."
                                }
                              />
                              {targetField?.help_text ? (
                                <p className="text-xs text-muted-foreground">
                                  {targetField.help_text}
                                </p>
                              ) : null}
                            </div>
                          )}

                          {extraFields.map((field) => (
                            <div key={field.name} className="space-y-1.5">
                              <Label htmlFor={`generic-opt-${field.name}`}>{field.label}</Label>
                              <Input
                                id={`generic-opt-${field.name}`}
                                type={
                                  field.field_type === "integer"
                                    ? "number"
                                    : field.field_type === "url"
                                      ? "url"
                                      : "text"
                                }
                                value={genericOptions[field.name] ?? ""}
                                onChange={(e) =>
                                  setGenericOptions((prev) => ({
                                    ...prev,
                                    [field.name]: e.target.value,
                                  }))
                                }
                                placeholder={field.placeholder}
                              />
                              {field.help_text ? (
                                <p className="text-xs text-muted-foreground">{field.help_text}</p>
                              ) : null}
                            </div>
                          ))}

                          <div className="flex items-center gap-3 rounded-lg border border-border/80 bg-surface-subtle/40 p-3">
                            <Switch
                              id="generic-include-descriptions"
                              checked={genericIncludeDescriptions}
                              onCheckedChange={setGenericIncludeDescriptions}
                            />
                            <Label
                              htmlFor="generic-include-descriptions"
                              className="cursor-pointer text-sm"
                            >
                              Fetch full job descriptions per posting
                            </Label>
                          </div>
                        </>
                      );
                    })()}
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
              <CardTitle>Step 2 — Schedule &amp; Company Link</CardTitle>
              <CardDescription>
                Leave Company on auto-create to automatically create and link the company record.
              </CardDescription>
            </CardHeader>
            <CardContent>
              <form onSubmit={handleCreate} className="space-y-4">
                {submitError ? (
                  <div
                    role="alert"
                    className="flex items-start gap-2 rounded-lg border border-status-danger-border bg-status-danger-bg p-3 text-sm text-status-danger"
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
                  <Select
                    id="source-company"
                    value={companyId}
                    onChange={(e) => setCompanyId(e.target.value)}
                    wrapperClassName="w-full"
                  >
                    <option value="">Auto-create from source name</option>
                    {companies.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.name}
                      </option>
                    ))}
                  </Select>
                </div>

                <div className="flex flex-col gap-3 rounded-xl border border-border/80 bg-surface-subtle/40 p-3.5 sm:flex-row sm:items-center sm:justify-between">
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

                <div className="flex flex-col-reverse gap-2 pt-2 sm:flex-row sm:justify-end">
                  <Button asChild variant="outline">
                    <Link to="/sources">Cancel</Link>
                  </Button>
                  <Button
                    type="submit"
                    variant="brand"
                    disabled={createSource.isPending || triggerScan.isPending}
                  >
                    {createSource.isPending || triggerScan.isPending ? (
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
        </>
      )}
    </div>
  );
}
