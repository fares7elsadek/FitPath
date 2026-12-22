import { screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { http, HttpResponse } from "msw";
import { beforeEach, describe, expect, it } from "vitest";

import { AppRoutes } from "@/App";
import { server } from "@/test/setup";
import { renderWithProviders } from "@/test/utils";

function mockAuthenticatedUser() {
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

describe("Sources flows", () => {
  beforeEach(() => {
    mockAuthenticatedUser();
  });

  it("renders sources list and filters by provider", async () => {
    const user = userEvent.setup();
    const seenParams: string[] = [];

    server.use(
      http.get("/api/v1/sources", ({ request }) => {
        const url = new URL(request.url);
        seenParams.push(url.searchParams.get("provider_kind") ?? "all");
        return HttpResponse.json({
          items: [
            {
              id: "22222222-2222-2222-2222-222222222222",
              company_id: null,
              provider_kind: "ashby",
              provider_key: "adjoe",
              display_name: "adjoe",
              careers_url: "https://jobs.ashbyhq.com/adjoe",
              config: { board_name: "adjoe" },
              enabled: true,
              scan_interval_minutes: 15,
              next_scan_at: "2026-12-22T01:00:00Z",
              last_scan_started_at: "2026-12-22T00:00:00Z",
              last_success_at: "2026-12-22T00:00:01Z",
              last_error_at: null,
              last_error: null,
              consecutive_failures: 0,
              last_posting_count: 14,
              created_at: "2026-12-21T21:00:00Z",
              updated_at: "2026-12-22T00:00:01Z",
            },
          ],
          total: 1,
          page: 1,
          size: 20,
          pages: 1,
        });
      }),
    );

    renderWithProviders(<AppRoutes />, { initialEntries: ["/sources"] });

    expect(await screen.findByRole("link", { name: "adjoe" })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "View adjoe" })).toHaveAttribute(
      "href",
      "/sources/22222222-2222-2222-2222-222222222222",
    );
    expect(screen.getByText("Healthy")).toBeInTheDocument();

    await user.selectOptions(screen.getByLabelText("Filter by provider"), "ashby");
    await waitFor(() => {
      expect(seenParams).toContain("ashby");
    });
  });

  it("auto-detects ATS in Add-Source wizard and creates source", async () => {
    const user = userEvent.setup();
    let createdPayload: Record<string, unknown> | null = null;

    server.use(
      http.get("/api/v1/companies", () =>
        HttpResponse.json({ items: [], total: 0, page: 1, size: 100, pages: 0 }),
      ),
      http.post("/api/v1/sources/detect", () =>
        HttpResponse.json({
          provider_kind: "ashby",
          provider_key: "linear",
          config: { board_name: "linear" },
          suggested_name: "Linear",
          confidence: "direct_url",
        }),
      ),
      http.post("/api/v1/sources", async ({ request }) => {
        createdPayload = (await request.json()) as Record<string, unknown>;
        return HttpResponse.json(
          {
            id: "33333333-3333-3333-3333-333333333333",
            company_id: "44444444-4444-4444-4444-444444444444",
            provider_kind: "ashby",
            provider_key: "linear",
            display_name: "Linear",
            careers_url: "https://jobs.ashbyhq.com/linear",
            config: { board_name: "linear" },
            enabled: true,
            scan_interval_minutes: 360,
            next_scan_at: "2026-12-22T00:30:00Z",
            last_scan_started_at: null,
            last_success_at: null,
            last_error_at: null,
            last_error: null,
            consecutive_failures: 0,
            last_posting_count: null,
            created_at: "2026-12-22T00:25:00Z",
            updated_at: "2026-12-22T00:25:00Z",
          },
          { status: 201 },
        );
      }),
      http.post("/api/v1/sources/33333333-3333-3333-3333-333333333333/scan", () =>
        HttpResponse.json({
          source_id: "33333333-3333-3333-3333-333333333333",
          enqueued: true,
          message: "Scan task enqueued.",
        }),
      ),
      http.get("/api/v1/sources/33333333-3333-3333-3333-333333333333", () =>
        HttpResponse.json({
          id: "33333333-3333-3333-3333-333333333333",
          company_id: null,
          provider_kind: "ashby",
          provider_key: "linear",
          display_name: "Linear",
          careers_url: "https://jobs.ashbyhq.com/linear",
          config: { board_name: "linear" },
          enabled: true,
          scan_interval_minutes: 360,
          next_scan_at: "2026-12-22T00:30:00Z",
          last_scan_started_at: null,
          last_success_at: null,
          last_error_at: null,
          last_error: null,
          consecutive_failures: 0,
          last_posting_count: null,
          created_at: "2026-12-22T00:25:00Z",
          updated_at: "2026-12-22T00:25:00Z",
        }),
      ),
      http.get("/api/v1/sources/33333333-3333-3333-3333-333333333333/runs", () =>
        HttpResponse.json({ items: [], total: 0, page: 1, size: 15, pages: 0 }),
      ),
    );

    renderWithProviders(<AppRoutes />, { initialEntries: ["/sources/new"] });

    await user.type(
      await screen.findByLabelText("Careers URL"),
      "https://jobs.ashbyhq.com/linear",
    );
    await user.click(screen.getByRole("button", { name: "Detect ATS" }));

    expect(await screen.findByText("Detected supported ATS board")).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Create source" }));

    await waitFor(() => {
      expect(createdPayload).not.toBeNull();
      expect(createdPayload?.provider_kind).toBe("ashby");
    });
  });

  it("stops polling when a triggered scan succeeds even with server clock skew", async () => {
    const user = userEvent.setup();
    const sourceId = "55555555-5555-5555-5555-555555555555";
    let runsPollCount = 0;
    let scanCompleted = false;

    const baseSource = {
      id: sourceId,
      company_id: null,
      provider_kind: "ashby",
      provider_key: "acme",
      display_name: "Acme",
      careers_url: "https://jobs.ashbyhq.com/acme",
      config: { board_name: "acme" },
      enabled: true,
      scan_interval_minutes: 60,
      next_scan_at: "2026-12-22T01:00:00Z",
      last_scan_started_at: null,
      last_success_at: null,
      last_error_at: null,
      last_error: null,
      consecutive_failures: 0,
      last_posting_count: null,
      created_at: "2026-12-21T21:00:00Z",
      updated_at: "2026-12-21T21:00:00Z",
    };

    const previousRun = {
      id: "run-old",
      source_id: sourceId,
      started_at: "2026-12-21T22:00:00Z",
      finished_at: "2026-12-21T22:00:05Z",
      status: "failed",
      is_complete: false,
      postings_seen: 0,
      postings_new: 0,
      postings_updated: 0,
      postings_closed: 0,
      http_requests: 1,
      error_type: "TimeoutError",
      error_detail: "Timed out",
    };

    server.use(
      http.get(`/api/v1/sources/${sourceId}`, () =>
        HttpResponse.json(
          scanCompleted
            ? {
                ...baseSource,
                last_success_at: "2020-01-01T00:00:05Z",
                last_posting_count: 12,
              }
            : baseSource,
        ),
      ),
      http.get(`/api/v1/sources/${sourceId}/runs`, () => {
        runsPollCount += 1;
        if (runsPollCount === 1) {
          return HttpResponse.json({
            items: [previousRun],
            total: 1,
            page: 1,
            size: 15,
            pages: 1,
          });
        }
        if (runsPollCount === 2) {
          // Server timestamp intentionally far behind Date.now() to simulate clock skew
          return HttpResponse.json({
            items: [
              {
                ...previousRun,
                id: "run-new",
                started_at: "2020-01-01T00:00:00Z",
                finished_at: null,
                status: "running",
                error_type: null,
                error_detail: null,
              },
              previousRun,
            ],
            total: 2,
            page: 1,
            size: 15,
            pages: 1,
          });
        }
        scanCompleted = true;
        return HttpResponse.json({
          items: [
            {
              ...previousRun,
              id: "run-new",
              started_at: "2020-01-01T00:00:00Z",
              finished_at: "2020-01-01T00:00:05Z",
              status: "succeeded",
              is_complete: true,
              postings_seen: 12,
              http_requests: 2,
              error_type: null,
              error_detail: null,
            },
            previousRun,
          ],
          total: 2,
          page: 1,
          size: 15,
          pages: 1,
        });
      }),
      http.post(`/api/v1/sources/${sourceId}/scan`, () =>
        HttpResponse.json({
          source_id: sourceId,
          enqueued: true,
          message: "Scan task enqueued.",
        }),
      ),
    );

    renderWithProviders(<AppRoutes />, { initialEntries: [`/sources/${sourceId}`] });

    expect(await screen.findByRole("heading", { name: "Acme" })).toBeInTheDocument();
    expect(screen.getByText("Pending")).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Scan now" }));

    expect(await screen.findByRole("button", { name: /Scanning/i })).toBeDisabled();

    // Wait for the next poll (3s interval) to observe completion and stop polling
    await waitFor(
      () => {
        expect(screen.getByRole("button", { name: "Scan now" })).toBeEnabled();
        expect(screen.getByText("Succeeded")).toBeInTheDocument();
        expect(screen.getByText("Healthy")).toBeInTheDocument();
      },
      { timeout: 6_000 },
    );
  });

  it("automatically polls an in-progress run loaded on page mount until completion", async () => {
    const sourceId = "66666666-6666-6666-6666-666666666666";
    let runsPollCount = 0;

    server.use(
      http.get(`/api/v1/sources/${sourceId}`, () =>
        HttpResponse.json({
          id: sourceId,
          company_id: null,
          provider_kind: "greenhouse",
          provider_key: "stripe",
          display_name: "Stripe",
          careers_url: "https://boards.greenhouse.io/stripe",
          config: { board_token: "stripe" },
          enabled: true,
          scan_interval_minutes: 60,
          next_scan_at: "2026-12-22T01:00:00Z",
          last_scan_started_at: "2026-12-22T00:00:00Z",
          last_success_at: runsPollCount >= 2 ? "2026-12-22T00:00:04Z" : null,
          last_error_at: null,
          last_error: null,
          consecutive_failures: 0,
          last_posting_count: runsPollCount >= 2 ? 25 : null,
          created_at: "2026-12-21T21:00:00Z",
          updated_at: "2026-12-22T00:00:00Z",
        }),
      ),
      http.get(`/api/v1/sources/${sourceId}/runs`, () => {
        runsPollCount += 1;
        return HttpResponse.json({
          items: [
            {
              id: "run-active",
              source_id: sourceId,
              started_at: "2026-12-22T00:00:00Z",
              finished_at: runsPollCount >= 2 ? "2026-12-22T00:00:04Z" : null,
              status: runsPollCount >= 2 ? "succeeded" : "running",
              is_complete: runsPollCount >= 2,
              postings_seen: runsPollCount >= 2 ? 25 : 0,
              postings_new: 0,
              postings_updated: 0,
              postings_closed: 0,
              http_requests: runsPollCount >= 2 ? 3 : 0,
              error_type: null,
              error_detail: null,
            },
          ],
          total: 1,
          page: 1,
          size: 15,
          pages: 1,
        });
      }),
    );

    renderWithProviders(<AppRoutes />, { initialEntries: [`/sources/${sourceId}`] });

    expect(await screen.findByText("Running")).toBeInTheDocument();
    expect(await screen.findByRole("button", { name: /Scanning/i })).toBeDisabled();

    await waitFor(
      () => {
        expect(screen.getByText("Succeeded")).toBeInTheDocument();
        expect(screen.getByText("Healthy")).toBeInTheDocument();
        expect(screen.getByRole("button", { name: "Scan now" })).toBeEnabled();
      },
      { timeout: 6_000 },
    );
  });
});
