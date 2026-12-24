import type { ProviderKind } from "@/api/types";

export type AtsProviderKind = Exclude<ProviderKind, "manual">;

export const NATIVE_PROVIDER_KINDS: ReadonlySet<ProviderKind> = new Set<ProviderKind>([
  "greenhouse",
  "lever",
  "ashby",
  "workable",
  "recruitee",
  "teamtailor",
  "smartrecruiters",
  "personio",
]);

export const PROVIDER_LABELS: Partial<Record<ProviderKind, string>> = {
  greenhouse: "Greenhouse",
  lever: "Lever",
  ashby: "Ashby",
  workable: "Workable",
  recruitee: "Recruitee",
  teamtailor: "Teamtailor",
  smartrecruiters: "SmartRecruiters",
  personio: "Personio",
  manual: "Manual",
  workday: "Workday",
  bamboohr: "BambooHR",
  breezy: "Breezy HR",
  icims: "iCIMS",
  rippling: "Rippling",
  gem: "Gem",
  pinpoint: "Pinpoint",
  jobvite: "Jobvite",
  jazzhr: "JazzHR",
  paylocity: "Paylocity",
  paycom: "Paycom",
  ukg: "UKG Pro",
  dayforce: "Dayforce",
  taleo: "Taleo Business Edition",
  taleo_enterprise: "Taleo Enterprise",
  clearcompany: "ClearCompany",
  softgarden: "Softgarden",
  join_com: "JOIN",
  manatal: "Manatal",
  hireology: "Hireology",
  zoho_recruit: "Zoho Recruit",
  adp: "ADP Workforce Now",
  cornerstone: "Cornerstone OnDemand",
  successfactors: "SAP SuccessFactors",
  recruiterbox: "Recruiterbox",
  eightfold: "Eightfold AI",
  applicantpro: "ApplicantPro",
  beisen: "Beisen",
  beisen_legacy: "Beisen (Legacy)",
  catsone: "CATS",
  darwinbox: "Darwinbox",
  feishu_hire: "Feishu Hire",
  greeting: "Greeting",
  gupy: "Gupy",
  herp: "HERP Hire",
  hrmos: "HRMOS",
  keka: "Keka",
  ninehire: "Ninehire",
  pageup: "PageUp",
  peopleadmin: "PeopleAdmin",
  talentio: "Talentio",
  talentsoft: "Cegid Talentsoft",
  varbi: "Varbi",
  wintalent: "WinTalent",
};

export function getProviderLabel(kind: ProviderKind | string): string {
  const known = PROVIDER_LABELS[kind as ProviderKind];
  if (known) return known;
  return kind
    .split(/[_-]+/)
    .filter(Boolean)
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
    .join(" ");
}

export const ATS_PROVIDER_OPTIONS: Array<{ value: AtsProviderKind; label: string }> = [
  { value: "greenhouse", label: "Greenhouse" },
  { value: "lever", label: "Lever" },
  { value: "ashby", label: "Ashby" },
  { value: "workable", label: "Workable" },
  { value: "recruitee", label: "Recruitee" },
  { value: "teamtailor", label: "Teamtailor" },
  { value: "smartrecruiters", label: "SmartRecruiters" },
  { value: "personio", label: "Personio" },
  { value: "workday", label: "Workday" },
  { value: "bamboohr", label: "BambooHR" },
  { value: "breezy", label: "Breezy HR" },
  { value: "icims", label: "iCIMS" },
  { value: "rippling", label: "Rippling" },
  { value: "gem", label: "Gem" },
  { value: "pinpoint", label: "Pinpoint" },
  { value: "jobvite", label: "Jobvite" },
  { value: "jazzhr", label: "JazzHR" },
  { value: "paylocity", label: "Paylocity" },
  { value: "paycom", label: "Paycom" },
  { value: "ukg", label: "UKG Pro" },
  { value: "dayforce", label: "Dayforce" },
  { value: "taleo", label: "Taleo Business Edition" },
  { value: "taleo_enterprise", label: "Taleo Enterprise" },
  { value: "clearcompany", label: "ClearCompany" },
  { value: "softgarden", label: "Softgarden" },
  { value: "join_com", label: "JOIN" },
  { value: "manatal", label: "Manatal" },
  { value: "hireology", label: "Hireology" },
  { value: "zoho_recruit", label: "Zoho Recruit" },
  { value: "adp", label: "ADP Workforce Now" },
  { value: "cornerstone", label: "Cornerstone OnDemand" },
  { value: "successfactors", label: "SAP SuccessFactors" },
  { value: "recruiterbox", label: "Recruiterbox" },
  { value: "eightfold", label: "Eightfold AI" },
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
