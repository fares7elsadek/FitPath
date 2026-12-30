import { Check, Copy, ExternalLink, Globe, Laptop, MapPin } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { toast } from "sonner";

import { PageHeader } from "@/components/common/PageHeader";
import { SegmentedTabs } from "@/components/common/SegmentedTabs";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import {
  buildLinkedInAiPrompt,
  buildLinkedInAiSearchUrl,
  DEFAULT_TIME_POSTED,
  getTimePostedPromptPhrase,
  LINKEDIN_AI_SEARCHES,
  TIME_POSTED_OPTIONS,
  type LinkedInAiSearchPreset,
  type LinkedInTimePosted,
} from "@/features/linkedin-search/search-presets";

async function copyTextToClipboard(text: string): Promise<void> {
  if (navigator.clipboard?.writeText) {
    await navigator.clipboard.writeText(text);
    return;
  }

  const textarea = document.createElement("textarea");
  textarea.value = text;
  textarea.setAttribute("readonly", "");
  textarea.style.position = "fixed";
  textarea.style.opacity = "0";
  document.body.appendChild(textarea);
  textarea.select();
  const ok = document.execCommand("copy");
  document.body.removeChild(textarea);
  if (!ok) {
    throw new Error("Clipboard copy failed");
  }
}

function ScopeBadge({ preset }: { preset: LinkedInAiSearchPreset }) {
  if (!preset.scopeBadge) return null;

  if (preset.scopeBadge.kind === "remote") {
    return (
      <Badge variant="info">
        <Laptop className="h-3 w-3" strokeWidth={1.5} />
        {preset.scopeBadge.label}
      </Badge>
    );
  }

  if (preset.scopeBadge.kind === "location") {
    return (
      <Badge variant="default">
        <MapPin className="h-3 w-3" strokeWidth={1.5} />
        {preset.scopeBadge.label}
      </Badge>
    );
  }

  return (
    <Badge variant="outline">
      <Globe className="h-3 w-3" strokeWidth={1.5} />
      {preset.scopeBadge.label}
    </Badge>
  );
}

export function LinkedInSearchPage() {
  const [timePosted, setTimePosted] = useState<LinkedInTimePosted>(DEFAULT_TIME_POSTED);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const copyTimerRef = useRef<number | null>(null);

  useEffect(() => {
    return () => {
      if (copyTimerRef.current !== null) {
        window.clearTimeout(copyTimerRef.current);
      }
    };
  }, []);

  const activeTimePhrase = getTimePostedPromptPhrase(timePosted);

  async function handleCopy(preset: LinkedInAiSearchPreset) {
    const prompt = buildLinkedInAiPrompt(preset, { timePosted });
    try {
      await copyTextToClipboard(prompt);
      setCopiedId(preset.id);
      if (copyTimerRef.current !== null) {
        window.clearTimeout(copyTimerRef.current);
      }
      copyTimerRef.current = window.setTimeout(() => {
        setCopiedId(null);
      }, 2000);
      toast.success(`Copied "${preset.title}" prompt`);
    } catch {
      toast.error("Could not copy to clipboard");
    }
  }

  return (
    <div className="space-y-6">
      <PageHeader
        title="LinkedIn AI Search"
        badge={<Badge variant="secondary">{LINKEDIN_AI_SEARCHES.length} presets</Badge>}
        description="Natural-language prompts for LinkedIn's AI job search. Copy a prompt or open it directly on LinkedIn."
      />

      {/* Recency selector appended directly to each natural-language prompt */}
      <div className="flex flex-col gap-3 rounded-[14px] border border-border bg-card p-3.5 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:gap-3">
          <span className="text-xs font-medium text-muted-foreground">Posted within</span>
          <SegmentedTabs
            variant="pill"
            ariaLabel="Filter LinkedIn AI search prompt by date posted"
            items={TIME_POSTED_OPTIONS}
            value={timePosted}
            onChange={setTimePosted}
          />
        </div>

        <p className="text-xs text-muted-foreground">
          {activeTimePhrase ? (
            <>
              Appends{" "}
              <span className="font-medium text-foreground-secondary">
                &ldquo;{activeTimePhrase}&rdquo;
              </span>{" "}
              to each prompt
            </>
          ) : (
            "No date window appended to prompts"
          )}
        </p>
      </div>

      {/* AI search preset cards */}
      <div className="space-y-4">
        {LINKEDIN_AI_SEARCHES.map((preset) => {
          const isCopied = copiedId === preset.id;
          const searchUrl = buildLinkedInAiSearchUrl(preset, { timePosted });

          return (
            <Card key={preset.id}>
              <CardHeader className="gap-3 border-b border-border pb-4 sm:flex-row sm:items-start sm:justify-between">
                <div className="min-w-0 space-y-1.5">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="inline-flex h-6 min-w-6 items-center justify-center rounded-[6px] border border-brand-border bg-brand-subtle px-1.5 font-mono text-xs font-medium tabular-nums text-brand">
                      {String(preset.number).padStart(2, "0")}
                    </span>
                    <CardTitle className="text-base">{preset.title}</CardTitle>
                    <ScopeBadge preset={preset} />
                  </div>
                  <CardDescription>{preset.description}</CardDescription>
                </div>

                <div className="grid grid-cols-2 gap-2 sm:flex sm:shrink-0 sm:items-center">
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={() => void handleCopy(preset)}
                    aria-label={`Copy ${preset.title} prompt`}
                  >
                    {isCopied ? (
                      <>
                        <Check className="h-3.5 w-3.5 text-status-success" strokeWidth={2} />
                        Copied
                      </>
                    ) : (
                      <>
                        <Copy className="h-3.5 w-3.5" strokeWidth={1.5} />
                        Copy prompt
                      </>
                    )}
                  </Button>
                  <Button asChild variant="brand" size="sm">
                    <a
                      href={searchUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      aria-label={`Search ${preset.title} in LinkedIn`}
                    >
                      Search LinkedIn
                      <ExternalLink className="h-3.5 w-3.5" strokeWidth={1.5} />
                    </a>
                  </Button>
                </div>
              </CardHeader>

              <CardContent className="space-y-3 pt-4">
                <div className="rounded-[10px] border border-border bg-surface-subtle/55 px-4 py-3">
                  <p className="break-words text-sm leading-6 text-foreground select-all">
                    {preset.basePrompt}
                    {activeTimePhrase ? (
                      <>
                        {" "}
                        <span className="font-medium text-brand">{activeTimePhrase}</span>
                      </>
                    ) : null}
                  </p>
                </div>

                <div className="flex flex-wrap items-center gap-1.5 text-xs text-muted-foreground">
                  <span className="font-medium text-foreground-secondary">Targets:</span>
                  {preset.targets.map((target) => (
                    <span
                      key={target}
                      className="rounded-[5px] border border-border bg-surface-subtle px-1.5 py-0.5 text-[11px] text-foreground-secondary"
                    >
                      {target}
                    </span>
                  ))}
                </div>
              </CardContent>
            </Card>
          );
        })}
      </div>
    </div>
  );
}
