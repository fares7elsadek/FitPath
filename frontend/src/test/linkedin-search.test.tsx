import { screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { http, HttpResponse } from "msw";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { AppRoutes } from "@/App";
import {
  buildLinkedInAiPrompt,
  buildLinkedInAiSearchUrl,
  DEFAULT_TIME_POSTED,
  LINKEDIN_AI_SEARCHES,
} from "@/features/linkedin-search/search-presets";
import { server } from "@/test/setup";
import { renderWithProviders } from "@/test/utils";

function mockAuth() {
  server.use(
    http.post("/api/v1/auth/refresh", () =>
      HttpResponse.json({
        token_type: "bearer",
        access_token: "acc-token",
        access_token_expires_at: "2026-12-29T20:00:00Z",
      }),
    ),
    http.get("/api/v1/auth/me", () =>
      HttpResponse.json({
        id: "11111111-1111-1111-1111-111111111111",
        firstname: "Fares",
        lastname: "Elsadek",
        email: "fares@example.com",
        username: "fares",
      }),
    ),
  );
}

describe("LinkedIn AI Search prompt & URL builder", () => {
  it("builds natural-language prompts with optional recency phrases", () => {
    const abroad = LINKEDIN_AI_SEARCHES.find((p) => p.id === "abroad-relocation-visa")!;

    expect(buildLinkedInAiPrompt(abroad, { timePosted: "r86400" })).toBe(
      "Junior or mid-level backend software engineer roles working on distributed systems or microservices that offer visa sponsorship or relocation support posted in the past 24 hours",
    );
    expect(buildLinkedInAiPrompt(abroad, { timePosted: "r604800" })).toBe(
      `${abroad.basePrompt} posted in the past week`,
    );
    expect(buildLinkedInAiPrompt(abroad, { timePosted: "r2592000" })).toBe(
      `${abroad.basePrompt} posted in the past month`,
    );
    expect(buildLinkedInAiPrompt(abroad, { timePosted: "any" })).toBe(abroad.basePrompt);
    expect(buildLinkedInAiPrompt(abroad)).toBe(abroad.basePrompt);
  });

  it("uses natural-language descriptions without legacy boolean operators", () => {
    for (const preset of LINKEDIN_AI_SEARCHES) {
      expect(preset.basePrompt).not.toMatch(/\b(?:AND|OR|NOT)\b/);
      expect(preset.basePrompt).not.toMatch(/[()"]/);
    }
  });

  it("encodes the AI search prompt into LinkedIn's semantic search-results URL", () => {
    const remote = LINKEDIN_AI_SEARCHES.find((p) => p.id === "remote")!;
    const remoteUrl = new URL(buildLinkedInAiSearchUrl(remote, { timePosted: "r86400" }));

    expect(remoteUrl.origin + remoteUrl.pathname).toBe(
      "https://www.linkedin.com/jobs/search-results/",
    );
    expect(remoteUrl.searchParams.get("keywords")).toBe(
      buildLinkedInAiPrompt(remote, { timePosted: "r86400" }),
    );
    expect(remoteUrl.searchParams.get("origin")).toBe("SEMANTIC_SEARCH_LANDING_PAGE");
    expect(remoteUrl.searchParams.get("f_WT")).toBeNull();
    expect(remoteUrl.searchParams.get("f_TPR")).toBeNull();
    expect(remoteUrl.searchParams.get("sortBy")).toBeNull();
    expect(remoteUrl.searchParams.get("location")).toBeNull();
  });
});

describe("LinkedInSearchPage", () => {
  beforeEach(() => {
    mockAuth();
  });

  it("renders all 5 AI search presets with copy and LinkedIn search actions", async () => {
    renderWithProviders(<AppRoutes />, { initialEntries: ["/linkedin-search"] });

    expect(
      await screen.findByRole("heading", { name: "LinkedIn AI Search" }),
    ).toBeInTheDocument();

    for (const preset of LINKEDIN_AI_SEARCHES) {
      expect(screen.getByRole("heading", { name: preset.title })).toBeInTheDocument();

      const searchLink = screen.getByRole("link", {
        name: `Search ${preset.title} in LinkedIn`,
      });
      expect(searchLink).toHaveAttribute("target", "_blank");
      expect(searchLink).toHaveAttribute("rel", "noopener noreferrer");

      const parsed = new URL(searchLink.getAttribute("href")!);
      expect(parsed.origin + parsed.pathname).toBe(
        "https://www.linkedin.com/jobs/search-results/",
      );
      expect(parsed.searchParams.get("keywords")).toBe(
        buildLinkedInAiPrompt(preset, { timePosted: DEFAULT_TIME_POSTED }),
      );
      expect(parsed.searchParams.get("origin")).toBe("SEMANTIC_SEARCH_LANDING_PAGE");
    }
  });

  it("copies the exact AI search prompt including the selected recency window", async () => {
    const user = userEvent.setup();
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, "clipboard", {
      value: { writeText },
      configurable: true,
    });

    renderWithProviders(<AppRoutes />, { initialEntries: ["/linkedin-search"] });

    const copyBtn = await screen.findByRole("button", {
      name: "Copy Abroad, relocation or visa prompt",
    });
    await user.click(copyBtn);

    expect(writeText).toHaveBeenCalledTimes(1);
    expect(writeText).toHaveBeenCalledWith(
      buildLinkedInAiPrompt(LINKEDIN_AI_SEARCHES[0], { timePosted: DEFAULT_TIME_POSTED }),
    );
    expect(copyBtn).toHaveTextContent("Copied");
  });

  it("updates all prompts and LinkedIn search URLs when changing Posted within", async () => {
    const user = userEvent.setup();
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, "clipboard", {
      value: { writeText },
      configurable: true,
    });

    renderWithProviders(<AppRoutes />, { initialEntries: ["/linkedin-search"] });

    await screen.findByRole("heading", { name: "LinkedIn AI Search" });

    await user.click(screen.getByRole("tab", { name: "Past week" }));

    const aiPreset = LINKEDIN_AI_SEARCHES.find((p) => p.id === "ai-backend")!;
    const aiLink = screen.getByRole("link", { name: "Search AI backend in LinkedIn" });
    expect(new URL(aiLink.getAttribute("href")!).searchParams.get("keywords")).toBe(
      `${aiPreset.basePrompt} posted in the past week`,
    );

    await user.click(screen.getByRole("tab", { name: "Any time" }));
    expect(new URL(aiLink.getAttribute("href")!).searchParams.get("keywords")).toBe(
      aiPreset.basePrompt,
    );

    await user.click(screen.getByRole("button", { name: "Copy AI backend prompt" }));
    expect(writeText).toHaveBeenCalledWith(aiPreset.basePrompt);
  });

  it("redirects legacy /linkedin-dorks route to LinkedIn AI Search", async () => {
    renderWithProviders(<AppRoutes />, { initialEntries: ["/linkedin-dorks"] });

    expect(
      await screen.findByRole("heading", { name: "LinkedIn AI Search" }),
    ).toBeInTheDocument();
  });
});
