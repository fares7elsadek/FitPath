import { screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { http, HttpResponse } from "msw";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { AppRoutes } from "@/App";
import { server } from "@/test/setup";
import { renderWithProviders } from "@/test/utils";

const originalMatchMedia = window.matchMedia;

function mockViewportWidth(widthPx: number) {
  Object.defineProperty(window, "matchMedia", {
    writable: true,
    configurable: true,
    value: (query: string) => {
      const maxMatch = query.match(/max-width:\s*(\d+)px/);
      const minMatch = query.match(/min-width:\s*(\d+)px/);
      let matches = false;
      if (maxMatch) {
        matches = widthPx <= Number(maxMatch[1]);
      } else if (minMatch) {
        matches = widthPx >= Number(minMatch[1]);
      }
      return {
        matches,
        media: query,
        onchange: null,
        addEventListener: () => {},
        removeEventListener: () => {},
        addListener: () => {},
        removeListener: () => {},
        dispatchEvent: () => false,
      };
    },
  });
}

function mockAuth() {
  server.use(
    http.post("/api/v1/auth/refresh", () =>
      HttpResponse.json({
        token_type: "bearer",
        access_token: "acc-token",
        access_token_expires_at: "2026-12-22T01:00:00Z",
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

describe("Mobile responsive views & navigation", () => {
  beforeEach(() => {
    mockAuth();
    mockViewportWidth(375);
  });

  afterEach(() => {
    Object.defineProperty(window, "matchMedia", {
      writable: true,
      configurable: true,
      value: originalMatchMedia,
    });
  });

  it("opens and closes the mobile More navigation drawer with Escape", async () => {
    const user = userEvent.setup();
    server.use(
      http.get("/api/v1/sources", () =>
        HttpResponse.json({ items: [], total: 0, page: 1, size: 100, pages: 0 }),
      ),
      http.get("/api/v1/companies", () =>
        HttpResponse.json({ items: [], total: 0, page: 1, size: 1, pages: 0 }),
      ),
      http.get("/api/v1/jobs/stats", () =>
        HttpResponse.json({
          total_open: 2,
          total_closed: 0,
          by_decision: { relevant: 2, needs_review: 0, rejected: 0, pending: 0 },
          top_rejection_rules: [],
          new_today: 1,
          new_last_7_days: 2,
        }),
      ),
      http.get("/api/v1/applications/board", () =>
        HttpResponse.json({
          counts_by_status: { preparing: 1 },
          total_active: 1,
          total_applied_ever: 1,
          overdue_follow_ups: 0,
          upcoming_interviews: 0,
          items: [],
        }),
      ),
    );

    renderWithProviders(<AppRoutes />, { initialEntries: ["/"] });

    expect(await screen.findByRole("heading", { name: "Dashboard" })).toBeInTheDocument();
    expect(screen.getByRole("navigation", { name: "Mobile quick navigation" })).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "More navigation options" }));
    expect(screen.getByRole("dialog", { name: "Navigation menu" })).toBeInTheDocument();

    await user.keyboard("{Escape}");
    expect(screen.queryByRole("dialog", { name: "Navigation menu" })).not.toBeInTheDocument();
  });

  it("renders Jobs as mobile cards instead of a wide table at 375px", async () => {
    server.use(
      http.get("/api/v1/jobs/stats", () =>
        HttpResponse.json({
          total_open: 1,
          total_closed: 0,
          by_decision: { relevant: 1, needs_review: 0, rejected: 0, pending: 0 },
          top_rejection_rules: [],
          new_today: 1,
          new_last_7_days: 1,
        }),
      ),
      http.get("/api/v1/jobs", () =>
        HttpResponse.json({
          items: [
            {
              id: "77777777-7777-7777-7777-777777777777",
              company_id: null,
              company_name: "Linear",
              company_logo_url: null,
              title: "Senior Frontend Engineer",
              seniority: "senior",
              work_mode: "remote",
              employment_type: "full_time",
              location_keys: [],
              countries: ["DE"],
              locations_raw: [{ raw: "Remote (EU)", is_remote: true }],
              status: "open",
              posting_count: 1,
              is_repost: false,
              filter_decision: "relevant",
              has_override: false,
              override_decision: null,
              override_note: null,
              apply_url: "https://linear.app/jobs/1",
              posting_url: "https://linear.app/jobs/1",
              salary_min: null,
              salary_max: null,
              salary_currency: null,
              salary_interval: null,
              rule_results: [],
              extracted_facts: {},
              first_seen_at: "2026-12-22T10:00:00Z",
              last_seen_at: "2026-12-22T10:00:00Z",
            },
          ],
          total: 1,
          page: 1,
          size: 20,
          pages: 1,
        }),
      ),
    );

    renderWithProviders(<AppRoutes />, { initialEntries: ["/jobs"] });

    expect(await screen.findByText("Senior Frontend Engineer")).toBeInTheDocument();
    expect(screen.queryByRole("table")).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Apply" })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "View Senior Frontend Engineer" })).toBeInTheDocument();
  });
});
