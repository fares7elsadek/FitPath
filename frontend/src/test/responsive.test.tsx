import { screen, within } from "@testing-library/react";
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

function makeBoardApplications(count: number, status = "applied") {
  return Array.from({ length: count }, (_, idx) => ({
    id: `00000000-0000-0000-0000-${String(idx + 1).padStart(12, "0")}`,
    job_id: null,
    company_id: null,
    company_name: `Company ${idx + 1}`,
    company_logo_url: null,
    job_title: `Software Engineer #${idx + 1}`,
    job_url: null,
    location_summary: "Berlin",
    work_mode: "hybrid",
    status,
    applied_at: "2026-12-23T00:00:00Z",
    next_follow_up_at: null,
    recruiter_name: null,
    salary_expected: null,
    salary_offered: null,
    has_cv_yaml: true,
    has_cover_letter_yaml: false,
    cv_last_generated_at: "2026-12-23T00:00:00Z",
    cover_letter_last_generated_at: null,
    interview_count: 0,
    status_changed_at: "2026-12-23T00:00:00Z",
    created_at: "2026-12-23T00:00:00Z",
    updated_at: "2026-12-23T00:00:00Z",
  }));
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

  it("renders Jobs as mobile cards with visible Apply, Reject, and View actions at 375px", async () => {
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
    expect(screen.getByRole("button", { name: "Reject Senior Frontend Engineer" })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "View Senior Frontend Engineer" })).toBeInTheDocument();
  });

  it("paginates large application stages on mobile instead of infinite scrolling", async () => {
    const user = userEvent.setup();
    const items = makeBoardApplications(35, "applied");

    server.use(
      http.get("/api/v1/applications/board", () =>
        HttpResponse.json({
          counts_by_status: { applied: 35 },
          total_active: 35,
          total_applied_ever: 35,
          overdue_follow_ups: 0,
          upcoming_interviews: 0,
          items,
        }),
      ),
      http.get("/api/v1/applications", () =>
        HttpResponse.json({ items: [], total: 0, page: 1, size: 20, pages: 0 }),
      ),
    );

    renderWithProviders(<AppRoutes />, { initialEntries: ["/applications"] });

    expect(await screen.findByText("Software Engineer #1")).toBeInTheDocument();
    expect(screen.getByText("Software Engineer #15")).toBeInTheDocument();
    expect(screen.queryByText("Software Engineer #16")).not.toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Next" }));
    expect(await screen.findByText("Software Engineer #16")).toBeInTheDocument();
    expect(screen.queryByText("Software Engineer #1")).not.toBeInTheDocument();
  });

  it("windows desktop Kanban columns and supports column collapse for large application counts", async () => {
    mockViewportWidth(1280);
    const user = userEvent.setup();
    const items = makeBoardApplications(45, "applied");

    server.use(
      http.get("/api/v1/applications/board", () =>
        HttpResponse.json({
          counts_by_status: { applied: 45 },
          total_active: 45,
          total_applied_ever: 45,
          overdue_follow_ups: 0,
          upcoming_interviews: 0,
          items,
        }),
      ),
      http.get("/api/v1/applications", () =>
        HttpResponse.json({ items: [], total: 0, page: 1, size: 20, pages: 0 }),
      ),
    );

    renderWithProviders(<AppRoutes />, { initialEntries: ["/applications"] });

    const appliedCol = await screen.findByRole("region", { name: "Applied stage" });
    expect(within(appliedCol).getByText("Software Engineer #1")).toBeInTheDocument();
    expect(within(appliedCol).getByText("Software Engineer #20")).toBeInTheDocument();
    expect(within(appliedCol).queryByText("Software Engineer #21")).not.toBeInTheDocument();

    await user.click(within(appliedCol).getByRole("button", { name: "Load 20 more" }));
    expect(within(appliedCol).getByText("Software Engineer #21")).toBeInTheDocument();
    expect(within(appliedCol).getByText("Software Engineer #40")).toBeInTheDocument();

    // Collapsing a large column turns it into a slim rail and expanding brings it back
    await user.click(within(appliedCol).getByRole("button", { name: "Collapse Applied column" }));
    expect(screen.queryByRole("region", { name: "Applied stage" })).not.toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Expand Applied column" }));
    expect(await screen.findByRole("region", { name: "Applied stage" })).toBeInTheDocument();
  });
});
