export type LinkedInTimePosted = "any" | "r86400" | "r604800" | "r2592000";

export type LinkedInScopeKind = "remote" | "location" | "global";

export interface LinkedInAiSearchPreset {
  id: string;
  number: number;
  title: string;
  description: string;
  scopeBadge?: {
    label: string;
    kind: LinkedInScopeKind;
  };
  basePrompt: string;
  targets: readonly string[];
}

export interface LinkedInAiSearchOptions {
  timePosted?: LinkedInTimePosted;
}

export const DEFAULT_TIME_POSTED: LinkedInTimePosted = "r86400";

export const LINKEDIN_AI_SEARCHES: readonly LinkedInAiSearchPreset[] = [
  {
    id: "abroad-relocation-visa",
    number: 1,
    title: "Abroad, relocation or visa",
    description:
      "Junior and mid-level backend roles in distributed systems or microservices offering visa sponsorship or relocation support.",
    basePrompt:
      "Junior or mid-level backend software engineer roles working on distributed systems or microservices that offer visa sponsorship or relocation support",
    targets: [
      "Junior / Mid-level",
      "Distributed systems & microservices",
      "Visa sponsorship or relocation",
    ],
  },
  {
    id: "remote",
    number: 2,
    title: "Remote",
    description:
      "Remote-friendly junior and mid-level backend roles across Java, Spring Boot, Python, Go, and .NET/C# hiring internationally.",
    scopeBadge: {
      label: "Remote",
      kind: "remote",
    },
    basePrompt:
      "Remote junior or mid-level backend software engineer roles using Java, Spring Boot, Python, Go, or .NET and C# open to candidates worldwide and not restricted to the US",
    targets: ["Remote worldwide", "Java / Spring / Python / Go / .NET", "Not US-only"],
  },
  {
    id: "egypt",
    number: 3,
    title: "Egypt",
    description:
      "Full-time junior and mid-level backend engineering opportunities located in Egypt, excluding senior+ and intern roles.",
    scopeBadge: {
      label: "Location: Egypt",
      kind: "location",
    },
    basePrompt:
      "Junior or mid-level full-time backend software engineer roles in Egypt excluding senior, lead, principal, and internship positions",
    targets: ["Egypt", "Junior / Mid-level", "Full-time, no internships"],
  },
  {
    id: "early-career-programs",
    number: 4,
    title: "Early-career programs",
    description:
      "Junior, graduate, and SDE 1 engineering programs open to relocation, visa sponsorship, or remote work in any stack.",
    scopeBadge: {
      label: "Any language",
      kind: "global",
    },
    basePrompt:
      "Junior, graduate, or SDE 1 software engineer early-career roles in any programming language offering relocation support, visa sponsorship, or remote work",
    targets: ["Junior / Graduate / SDE 1", "Any language", "Relocation, visa, or remote"],
  },
  {
    id: "ai-backend",
    number: 5,
    title: "AI backend",
    description:
      "Junior and mid-level AI-focused backend roles working with LLMs, RAG, and vector databases, without a PhD requirement.",
    basePrompt:
      "Junior or mid-level AI backend or software engineer roles working with LLMs, RAG, or vector databases using Python, Java, .NET, or Go without requiring a PhD",
    targets: ["LLMs / RAG / Vector DBs", "Python / Java / .NET / Go", "No PhD required"],
  },
];

export const TIME_POSTED_OPTIONS: Array<{ id: LinkedInTimePosted; label: string }> = [
  { id: "r86400", label: "Past 24h" },
  { id: "r604800", label: "Past week" },
  { id: "r2592000", label: "Past month" },
  { id: "any", label: "Any time" },
];

export const TIME_POSTED_PROMPT_PHRASES: Record<Exclude<LinkedInTimePosted, "any">, string> = {
  r86400: "posted in the past 24 hours",
  r604800: "posted in the past week",
  r2592000: "posted in the past month",
};

export function getTimePostedPromptPhrase(timePosted?: LinkedInTimePosted): string | null {
  if (!timePosted || timePosted === "any") return null;
  return TIME_POSTED_PROMPT_PHRASES[timePosted];
}

export function buildLinkedInAiPrompt(
  preset: LinkedInAiSearchPreset,
  options: LinkedInAiSearchOptions = {},
): string {
  const timePhrase = getTimePostedPromptPhrase(options.timePosted);
  return timePhrase ? `${preset.basePrompt} ${timePhrase}` : preset.basePrompt;
}

export function buildLinkedInAiSearchUrl(
  preset: LinkedInAiSearchPreset,
  options: LinkedInAiSearchOptions = {},
): string {
  const prompt = buildLinkedInAiPrompt(preset, options);
  const params = new URLSearchParams();
  params.set("keywords", prompt);
  params.set("origin", "SEMANTIC_SEARCH_LANDING_PAGE");

  return `https://www.linkedin.com/jobs/search-results/?${params.toString()}`;
}
