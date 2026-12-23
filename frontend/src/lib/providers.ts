import type { ProviderKind } from "@/api/types";

export type AtsProviderKind = Exclude<ProviderKind, "manual">;

export const PROVIDER_LABELS: Record<ProviderKind, string> = {
  greenhouse: "Greenhouse",
  lever: "Lever",
  ashby: "Ashby",
  workable: "Workable",
  recruitee: "Recruitee",
  teamtailor: "Teamtailor",
  smartrecruiters: "SmartRecruiters",
  personio: "Personio",
  manual: "Manual",
};

export const ATS_PROVIDER_OPTIONS: Array<{ value: AtsProviderKind; label: string }> = [
  { value: "greenhouse", label: "Greenhouse" },
  { value: "lever", label: "Lever" },
  { value: "ashby", label: "Ashby" },
  { value: "workable", label: "Workable" },
  { value: "recruitee", label: "Recruitee" },
  { value: "teamtailor", label: "Teamtailor" },
  { value: "smartrecruiters", label: "SmartRecruiters" },
  { value: "personio", label: "Personio" },
];

export const SCAN_INTERVAL_PRESETS: Array<{ minutes: number; label: string }> = [
  { minutes: 15, label: "Every 15 min" },
  { minutes: 30, label: "Every 30 min" },
  { minutes: 60, label: "Every 1 hour" },
  { minutes: 180, label: "Every 3 hours" },
  { minutes: 360, label: "Every 6 hours" },
  { minutes: 720, label: "Every 12 hours" },
  { minutes: 1440, label: "Every 24 hours" },
];

export function parseBulkUrls(raw: string): string[] {
  return raw
    .split(/[\r\n,]+/)
    .map((line) => line.replace(/^[\s\-*•]+/, "").trim())
    .filter((line) => line.length > 0);
}
