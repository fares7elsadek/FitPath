export type LinkedInTimePosted = "any" | "r86400" | "r604800" | "r2592000";
export type LinkedInSortBy = "R" | "DD";

export interface LinkedInDorkPreset {
  id: string;
  number: number;
  title: string;
  description: string;
  filterNote?: string;
  query: string;
  linkedInParams?: {
    f_WT?: "1" | "2" | "3";
    location?: string;
  };
}

export interface LinkedInSearchOptions {
  timePosted?: LinkedInTimePosted;
  sortBy?: LinkedInSortBy;
}

export const LINKEDIN_DORKS: readonly LinkedInDorkPreset[] = [
  {
    id: "abroad-relocation-visa",
    number: 1,
    title: "Abroad, relocation or visa",
    description:
      "Backend & software engineering roles offering visa sponsorship or relocation packages, excluding senior+ titles.",
    query:
      '("backend engineer" OR "backend developer" OR "software engineer" OR "software developer") AND (backend OR "back-end" OR "distributed systems" OR microservices) AND ("visa sponsorship" OR "relocation support" OR "relocation package") NOT (senior OR lead OR staff OR principal OR "no visa sponsorship")',
  },
  {
    id: "remote",
    number: 2,
    title: "Remote",
    description:
      "Remote-friendly backend roles across Java, Spring Boot, Python, Go, and .NET/C#, excluding senior+ and US-only listings.",
    filterNote: "Filter: Remote",
    query:
      '("backend engineer" OR "backend developer" OR "software engineer") AND (Java OR "Spring Boot" OR Python OR Golang OR ".NET" OR "C#") AND (remote OR "work from anywhere") NOT (senior OR lead OR staff OR principal OR "US only")',
    linkedInParams: {
      f_WT: "2",
    },
  },
  {
    id: "egypt",
    number: 3,
    title: "Egypt",
    description:
      "Backend & software engineering opportunities located in Egypt, excluding senior, lead, principal, and intern roles.",
    filterNote: "Location: Egypt",
    query:
      '("backend engineer" OR "backend developer" OR "software engineer" OR "software developer") NOT (senior OR lead OR principal OR intern)',
    linkedInParams: {
      location: "Egypt",
    },
  },
  {
    id: "early-career-programs",
    number: 4,
    title: "Early-career programs",
    description:
      "Junior, graduate, and SDE 1 engineering programs open to relocation, visa sponsorship, or remote work.",
    filterNote: "Any language",
    query:
      '("junior software engineer" OR "graduate software engineer" OR "software engineer I" OR "SDE 1") AND ("relocation" OR "visa sponsorship" OR remote)',
  },
  {
    id: "ai-backend",
    number: 5,
    title: "AI backend",
    description:
      "AI-focused backend & software roles working with RAG, LLMs, and vector databases, excluding senior+ and PhD roles.",
    query:
      '("backend engineer" OR "software engineer" OR "AI engineer") AND (RAG OR LLM OR "vector database") AND (Python OR Java OR ".NET" OR Golang) NOT (senior OR lead OR staff OR PhD)',
  },
];

export const TIME_POSTED_OPTIONS: Array<{ id: LinkedInTimePosted; label: string }> = [
  { id: "any", label: "Any time" },
  { id: "r86400", label: "Past 24h" },
  { id: "r604800", label: "Past week" },
  { id: "r2592000", label: "Past month" },
];

export const SORT_BY_OPTIONS: Array<{ value: LinkedInSortBy; label: string }> = [
  { value: "R", label: "Most relevant" },
  { value: "DD", label: "Most recent" },
];

const WORKPLACE_TYPE_LABELS: Record<"1" | "2" | "3", string> = {
  "1": "On-site",
  "2": "Remote",
  "3": "Hybrid",
};

const TIME_POSTED_LABELS: Record<Exclude<LinkedInTimePosted, "any">, string> = {
  r86400: "Past 24 hours",
  r604800: "Past week",
  r2592000: "Past month",
};

export function buildLinkedInJobsSearchUrl(
  dork: LinkedInDorkPreset,
  options: LinkedInSearchOptions = {},
): string {
  const params = new URLSearchParams();
  params.set("keywords", dork.query);

  if (dork.linkedInParams?.f_WT) {
    params.set("f_WT", dork.linkedInParams.f_WT);
  }
  if (dork.linkedInParams?.location) {
    params.set("location", dork.linkedInParams.location);
  }
  if (options.timePosted && options.timePosted !== "any") {
    params.set("f_TPR", options.timePosted);
  }
  if (options.sortBy === "DD") {
    params.set("sortBy", "DD");
  }

  return `https://www.linkedin.com/jobs/search/?${params.toString()}`;
}

export function getActiveSearchParamLabels(
  dork: LinkedInDorkPreset,
  options: LinkedInSearchOptions = {},
): string[] {
  const labels: string[] = [];

  if (dork.linkedInParams?.f_WT) {
    labels.push(`Workplace: ${WORKPLACE_TYPE_LABELS[dork.linkedInParams.f_WT]}`);
  }
  if (dork.linkedInParams?.location) {
    labels.push(`Location: ${dork.linkedInParams.location}`);
  }
  if (options.timePosted && options.timePosted !== "any") {
    labels.push(`Posted: ${TIME_POSTED_LABELS[options.timePosted]}`);
  }
  if (options.sortBy === "DD") {
    labels.push("Sort: Most recent");
  }

  return labels;
}
