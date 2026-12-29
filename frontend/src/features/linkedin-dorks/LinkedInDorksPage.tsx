import { Check, Copy, ExternalLink, Globe, MapPin, SlidersHorizontal } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { toast } from "sonner";

import { PageHeader } from "@/components/common/PageHeader";
import { SegmentedTabs } from "@/components/common/SegmentedTabs";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Select } from "@/components/ui/select";
import {
  buildLinkedInJobsSearchUrl,
  getActiveSearchParamLabels,
  LINKEDIN_DORKS,
  SORT_BY_OPTIONS,
  TIME_POSTED_OPTIONS,
  type LinkedInDorkPreset,
  type LinkedInSortBy,
  type LinkedInTimePosted,
} from "@/features/linkedin-dorks/dorks-data";

const BOOLEAN_TOKEN_REGEX = /(\b(?:AND|OR|NOT)\b)/g;

function HighlightedDorkQuery({ query }: { query: string }) {
  const parts = query.split(BOOLEAN_TOKEN_REGEX);
  return (
    <>
      {parts.map((part, index) => {
        if (part === "AND" || part === "OR") {
          return (
            <span key={index} className="font-medium text-brand">
              {part}
            </span>
          );
        }
        if (part === "NOT") {
          return (
            <span key={index} className="font-medium text-status-danger">
              {part}
            </span>
          );
        }
        return <span key={index}>{part}</span>;
      })}
    </>
  );
}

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

function FilterNoteBadge({ dork }: { dork: LinkedInDorkPreset }) {
  if (!dork.filterNote) return null;

  if (dork.linkedInParams?.f_WT === "2") {
    return (
      <Badge variant="info">
        <SlidersHorizontal className="h-3 w-3" strokeWidth={1.5} />
        {dork.filterNote}
      </Badge>
    );
  }

  if (dork.linkedInParams?.location) {
    return (
      <Badge variant="default">
        <MapPin className="h-3 w-3" strokeWidth={1.5} />
        {dork.filterNote}
      </Badge>
    );
  }

  return (
    <Badge variant="outline">
      <Globe className="h-3 w-3" strokeWidth={1.5} />
      {dork.filterNote}
    </Badge>
  );
}

export function LinkedInDorksPage() {
  const [timePosted, setTimePosted] = useState<LinkedInTimePosted>("any");
  const [sortBy, setSortBy] = useState<LinkedInSortBy>("R");
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const copyTimerRef = useRef<number | null>(null);

  useEffect(() => {
    return () => {
      if (copyTimerRef.current !== null) {
        window.clearTimeout(copyTimerRef.current);
      }
    };
  }, []);

  async function handleCopy(dork: LinkedInDorkPreset) {
    try {
      await copyTextToClipboard(dork.query);
      setCopiedId(dork.id);
      if (copyTimerRef.current !== null) {
        window.clearTimeout(copyTimerRef.current);
      }
      copyTimerRef.current = window.setTimeout(() => {
        setCopiedId(null);
      }, 2000);
      toast.success(`Copied "${dork.title}" query`);
    } catch {
      toast.error("Could not copy to clipboard");
    }
  }

  return (
    <div className="space-y-6">
      <PageHeader
        title="LinkedIn Dorks"
        badge={<Badge variant="secondary">{LINKEDIN_DORKS.length} presets</Badge>}
        description="Curated Boolean search queries for LinkedIn Jobs. Copy a query or launch it directly with preset filters."
      />

      {/* Quick LinkedIn launch options */}
      <div className="flex flex-col gap-3 rounded-[14px] border border-border bg-card p-3.5 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:gap-3">
          <span className="text-xs font-medium text-muted-foreground">Posted within</span>
          <SegmentedTabs
            variant="pill"
            ariaLabel="Filter LinkedIn search by date posted"
            items={TIME_POSTED_OPTIONS}
            value={timePosted}
            onChange={setTimePosted}
          />
        </div>

        <div className="flex items-center gap-2.5">
          <label
            htmlFor="linkedin-dorks-sort"
            className="shrink-0 text-xs font-medium text-muted-foreground"
          >
            Sort by
          </label>
          <Select
            id="linkedin-dorks-sort"
            aria-label="Sort LinkedIn search results"
            value={sortBy}
            onChange={(e) => setSortBy(e.target.value as LinkedInSortBy)}
            wrapperClassName="w-full sm:w-auto"
          >
            {SORT_BY_OPTIONS.map((opt) => (
              <option key={opt.value} value={opt.value}>
                {opt.label}
              </option>
            ))}
          </Select>
        </div>
      </div>

      {/* Dork preset cards */}
      <div className="space-y-4">
        {LINKEDIN_DORKS.map((dork) => {
          const isCopied = copiedId === dork.id;
          const searchUrl = buildLinkedInJobsSearchUrl(dork, { timePosted, sortBy });
          const activeParams = getActiveSearchParamLabels(dork, { timePosted, sortBy });

          return (
            <Card key={dork.id}>
              <CardHeader className="gap-3 border-b border-border pb-4 sm:flex-row sm:items-start sm:justify-between">
                <div className="min-w-0 space-y-1.5">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="inline-flex h-6 min-w-6 items-center justify-center rounded-[6px] border border-brand-border bg-brand-subtle px-1.5 font-mono text-xs font-medium tabular-nums text-brand">
                      {String(dork.number).padStart(2, "0")}
                    </span>
                    <CardTitle className="text-base">{dork.title}</CardTitle>
                    <FilterNoteBadge dork={dork} />
                  </div>
                  <CardDescription>{dork.description}</CardDescription>
                </div>

                <div className="grid grid-cols-2 gap-2 sm:flex sm:shrink-0 sm:items-center">
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={() => void handleCopy(dork)}
                    aria-label={`Copy ${dork.title} query`}
                  >
                    {isCopied ? (
                      <>
                        <Check className="h-3.5 w-3.5 text-status-success" strokeWidth={2} />
                        Copied
                      </>
                    ) : (
                      <>
                        <Copy className="h-3.5 w-3.5" strokeWidth={1.5} />
                        Copy query
                      </>
                    )}
                  </Button>
                  <Button asChild variant="brand" size="sm">
                    <a
                      href={searchUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      aria-label={`Search ${dork.title} in LinkedIn`}
                    >
                      Search LinkedIn
                      <ExternalLink className="h-3.5 w-3.5" strokeWidth={1.5} />
                    </a>
                  </Button>
                </div>
              </CardHeader>

              <CardContent className="space-y-3 pt-4">
                <div className="rounded-[10px] border border-border bg-surface-subtle/55 px-4 py-3">
                  <code className="block break-words font-mono text-xs leading-6 text-foreground sm:text-[13px] select-all">
                    <HighlightedDorkQuery query={dork.query} />
                  </code>
                </div>

                <div className="flex flex-wrap items-center gap-1.5 text-xs text-muted-foreground">
                  <span className="font-medium text-foreground-secondary">LinkedIn params:</span>
                  {activeParams.length > 0 ? (
                    activeParams.map((label) => (
                      <span
                        key={label}
                        className="rounded-[5px] border border-border bg-surface-subtle px-1.5 py-0.5 font-mono text-[11px] text-foreground-secondary"
                      >
                        {label}
                      </span>
                    ))
                  ) : (
                    <span className="font-mono text-[11px]">Keywords only</span>
                  )}
                </div>
              </CardContent>
            </Card>
          );
        })}
      </div>
    </div>
  );
}
