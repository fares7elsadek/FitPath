import { screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { http, HttpResponse } from "msw";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { AppRoutes } from "@/App";
import {
  buildLinkedInJobsSearchUrl,
  LINKEDIN_DORKS,
} from "@/features/linkedin-dorks/dorks-data";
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

describe("LinkedIn Dorks URL builder", () => {
  it("encodes exact keywords and preset LinkedIn filters", () => {
    const remoteDork = LINKEDIN_DORKS.find((d) => d.id === "remote")!;
    const remoteUrl = new URL(buildLinkedInJobsSearchUrl(remoteDork));
    expect(remoteUrl.origin + remoteUrl.pathname).toBe("https://www.linkedin.com/jobs/search/");
    expect(remoteUrl.searchParams.get("keywords")).toBe(remoteDork.query);
    expect(remoteUrl.searchParams.get("f_WT")).toBe("2");
    expect(remoteUrl.searchParams.get("location")).toBeNull();

    const egyptDork = LINKEDIN_DORKS.find((d) => d.id === "egypt")!;
    const egyptUrl = new URL(buildLinkedInJobsSearchUrl(egyptDork));
    expect(egyptUrl.searchParams.get("keywords")).toBe(egyptDork.query);
    expect(egyptUrl.searchParams.get("location")).toBe("Egypt");
    expect(egyptUrl.searchParams.get("f_WT")).toBeNull();
  });

  it("applies optional date-posted and sort parameters", () => {
    const aiDork = LINKEDIN_DORKS.find((d) => d.id === "ai-backend")!;
    const url = new URL(
      buildLinkedInJobsSearchUrl(aiDork, { timePosted: "r86400", sortBy: "DD" }),
    );
    expect(url.searchParams.get("keywords")).toBe(aiDork.query);
    expect(url.searchParams.get("f_TPR")).toBe("r86400");
    expect(url.searchParams.get("sortBy")).toBe("DD");
  });
});

describe("LinkedInDorksPage", () => {
  beforeEach(() => {
    mockAuth();
  });

  it("renders all 5 presets with copy and LinkedIn search actions", async () => {
    renderWithProviders(<AppRoutes />, { initialEntries: ["/linkedin-dorks"] });

    expect(
      await screen.findByRole("heading", { name: "LinkedIn Dorks" }),
    ).toBeInTheDocument();

    for (const dork of LINKEDIN_DORKS) {
      expect(screen.getByRole("heading", { name: dork.title })).toBeInTheDocument();

      const searchLink = screen.getByRole("link", {
        name: `Search ${dork.title} in LinkedIn`,
      });
      expect(searchLink).toHaveAttribute("target", "_blank");
      expect(searchLink).toHaveAttribute("rel", "noopener noreferrer");

      const parsed = new URL(searchLink.getAttribute("href")!);
      expect(parsed.searchParams.get("keywords")).toBe(dork.query);
    }

    const remoteLink = screen.getByRole("link", { name: "Search Remote in LinkedIn" });
    expect(new URL(remoteLink.getAttribute("href")!).searchParams.get("f_WT")).toBe("2");

    const egyptLink = screen.getByRole("link", { name: "Search Egypt in LinkedIn" });
    expect(new URL(egyptLink.getAttribute("href")!).searchParams.get("location")).toBe("Egypt");
  });

  it("copies the exact boolean query when clicking Copy query", async () => {
    const user = userEvent.setup();
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, "clipboard", {
      value: { writeText },
      configurable: true,
    });

    renderWithProviders(<AppRoutes />, { initialEntries: ["/linkedin-dorks"] });

    const copyBtn = await screen.findByRole("button", {
      name: "Copy Abroad, relocation or visa query",
    });
    await user.click(copyBtn);

    expect(writeText).toHaveBeenCalledTimes(1);
    expect(writeText).toHaveBeenCalledWith(LINKEDIN_DORKS[0].query);
    expect(copyBtn).toHaveTextContent("Copied");
  });

  it("updates all LinkedIn search URLs when changing Posted within and Sort by", async () => {
    const user = userEvent.setup();

    renderWithProviders(<AppRoutes />, { initialEntries: ["/linkedin-dorks"] });

    await screen.findByRole("heading", { name: "LinkedIn Dorks" });

    await user.click(screen.getByRole("tab", { name: "Past 24h" }));
    await user.selectOptions(
      screen.getByLabelText("Sort LinkedIn search results"),
      "DD",
    );

    const aiLink = screen.getByRole("link", { name: "Search AI backend in LinkedIn" });
    const parsed = new URL(aiLink.getAttribute("href")!);
    expect(parsed.searchParams.get("f_TPR")).toBe("r86400");
    expect(parsed.searchParams.get("sortBy")).toBe("DD");
  });
});
