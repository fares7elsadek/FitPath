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

  it("supports filtering and rendering badges for all new ATS providers", async () => {
    const user = userEvent.setup();
    const seenParams: string[] = [];

    server.use(
      http.get("/api/v1/sources", ({ request }) => {
        const url = new URL(request.url);
        seenParams.push(url.searchParams.get("provider_kind") ?? "all");
        return HttpResponse.json({
          items: [
            {
              id: "77777777-7777-7777-7777-777777777771",
              company_id: null,
              provider_kind: "workable",
              provider_key: "acme-cloud",
              display_name: "Acme Cloud",
              careers_url: "https://apply.workable.com/acme-cloud",
              config: { account_slug: "acme-cloud" },
              enabled: true,
              scan_interval_minutes: 360,
              next_scan_at: null,
              last_scan_started_at: null,
              last_success_at: null,
              last_error_at: null,
              last_error: null,
              consecutive_failures: 0,
              last_posting_count: null,
              created_at: "2026-12-22T00:00:00Z",
              updated_at: "2026-12-22T00:00:00Z",
            },
            {
              id: "77777777-7777-7777-7777-777777777772",
              company_id: null,
              provider_kind: "personio",
              provider_key: "alpentech:en",
              display_name: "AlpenTech",
              careers_url: "https://alpentech.jobs.personio.de/xml?language=en",
              config: { company_slug: "alpentech", domain: "de", language: "en" },
              enabled: true,
              scan_interval_minutes: 360,
              next_scan_at: null,
              last_scan_started_at: null,
              last_success_at: null,
              last_error_at: null,
              last_error: null,
              consecutive_failures: 0,
              last_posting_count: null,
              created_at: "2026-12-22T00:00:00Z",
              updated_at: "2026-12-22T00:00:00Z",
            },
          ],
          total: 2,
          page: 1,
          size: 20,
          pages: 1,
        });
      }),
    );

    renderWithProviders(<AppRoutes />, { initialEntries: ["/sources"] });

    expect(await screen.findByRole("link", { name: "Acme Cloud" })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "AlpenTech" })).toBeInTheDocument();

    const filterSelect = screen.getByLabelText("Filter by provider");
    for (const kind of ["workable", "recruitee", "teamtailor", "smartrecruiters", "personio"]) {
      await user.selectOptions(filterSelect, kind);
      await waitFor(() => {
        expect(seenParams).toContain(kind);
      });
    }
  });

  it("configures new ATS providers manually in Add-Source wizard", async () => {
    const user = userEvent.setup();
    const createdPayloads: Array<Record<string, unknown>> = [];

    server.use(
      http.get("/api/v1/companies", () =>
        HttpResponse.json({ items: [], total: 0, page: 1, size: 100, pages: 0 }),
      ),
      http.post("/api/v1/sources", async ({ request }) => {
        const body = (await request.json()) as Record<string, unknown>;
        createdPayloads.push(body);
        return HttpResponse.json(
          {
            id: "88888888-8888-8888-8888-888888888888",
            company_id: null,
            provider_kind: body.provider_kind,
            provider_key: "alpentech:en",
            display_name: "AlpenTech",
            careers_url: null,
            config: body.config,
            enabled: true,
            scan_interval_minutes: 360,
            next_scan_at: null,
            last_scan_started_at: null,
            last_success_at: null,
            last_error_at: null,
            last_error: null,
            consecutive_failures: 0,
            last_posting_count: null,
            created_at: "2026-12-22T00:00:00Z",
            updated_at: "2026-12-22T00:00:00Z",
          },
          { status: 201 },
        );
      }),
      http.post("/api/v1/sources/88888888-8888-8888-8888-888888888888/scan", () =>
        HttpResponse.json({
          source_id: "88888888-8888-8888-8888-888888888888",
          enqueued: true,
          message: "Scan task enqueued.",
        }),
      ),
      http.get("/api/v1/sources/88888888-8888-8888-8888-888888888888", () =>
        HttpResponse.json({
          id: "88888888-8888-8888-8888-888888888888",
          company_id: null,
          provider_kind: "personio",
          provider_key: "alpentech:en",
          display_name: "AlpenTech",
          careers_url: null,
          config: { company_slug: "alpentech", domain: "com", language: "en" },
          enabled: true,
          scan_interval_minutes: 360,
          next_scan_at: null,
          last_scan_started_at: null,
          last_success_at: null,
          last_error_at: null,
          last_error: null,
          consecutive_failures: 0,
          last_posting_count: null,
          created_at: "2026-12-22T00:00:00Z",
          updated_at: "2026-12-22T00:00:00Z",
        }),
      ),
      http.get("/api/v1/sources/88888888-8888-8888-8888-888888888888/runs", () =>
        HttpResponse.json({ items: [], total: 0, page: 1, size: 15, pages: 0 }),
      ),
    );

    renderWithProviders(<AppRoutes />, { initialEntries: ["/sources/new"] });

    await user.click(await screen.findByRole("button", { name: /Manual ATS config/i }));

    const providerSelect = screen.getByLabelText("ATS Provider");

    // Verify Teamtailor custom RSS feed option renders cleanly
    await user.selectOptions(providerSelect, "teamtailor");
    await user.click(screen.getByRole("button", { name: "Custom RSS feed URL" }));
    expect(screen.getByLabelText("RSS feed URL")).toBeInTheDocument();

    // Verify SmartRecruiters fields render cleanly
    await user.selectOptions(providerSelect, "smartrecruiters");
    expect(screen.getByLabelText("Company identifier")).toBeInTheDocument();
    expect(screen.getByLabelText("Fetch full job descriptions per posting")).toBeChecked();

    // Verify Workable & Recruitee fields render cleanly
    await user.selectOptions(providerSelect, "workable");
    expect(screen.getByLabelText("Account slug")).toBeInTheDocument();

    await user.selectOptions(providerSelect, "recruitee");
    expect(screen.getByLabelText("Company subdomain")).toBeInTheDocument();

    // Submit a Personio source with domain + language
    await user.selectOptions(providerSelect, "personio");
    await user.type(screen.getByLabelText("Company slug"), "alpentech");
    await user.selectOptions(screen.getByLabelText("Domain"), "com");
    await user.type(screen.getByLabelText("Language code (optional)"), "en");

    await user.click(screen.getByRole("button", { name: "Create source" }));

    await waitFor(() => {
      expect(createdPayloads).toHaveLength(1);
      expect(createdPayloads[0]).toMatchObject({
        provider_kind: "personio",
        config: {
          company_slug: "alpentech",
          domain: "com",
          language: "en",
        },
      });
    });
  });

  it("bulk imports career page URLs with a periodic scan schedule and renders results", async () => {
    const user = userEvent.setup();
    let bulkPayload: Record<string, unknown> | null = null;

    server.use(
      http.get("/api/v1/companies", () =>
        HttpResponse.json({ items: [], total: 0, page: 1, size: 100, pages: 0 }),
      ),
      http.post("/api/v1/sources/bulk", async ({ request }) => {
        bulkPayload = (await request.json()) as Record<string, unknown>;
        return HttpResponse.json({
          total: 3,
          created: 2,
          duplicates: 0,
          failed: 1,
          scans_enqueued: 2,
          results: [
            {
              url: "https://apply.workable.com/acme-cloud",
              status: "created",
              provider_kind: "workable",
              provider_key: "acme-cloud",
              display_name: "Acme Cloud",
              source_id: "99999999-9999-9999-9999-999999999991",
              scan_enqueued: true,
              error: null,
            },
            {
              url: "https://alpentech.jobs.personio.de/xml",
              status: "created",
              provider_kind: "personio",
              provider_key: "alpentech",
              display_name: "AlpenTech",
              source_id: "99999999-9999-9999-9999-999999999992",
              scan_enqueued: true,
              error: null,
            },
            {
              url: "https://unknown.example.com/careers",
              status: "failed",
              provider_kind: null,
              provider_key: null,
              display_name: null,
              source_id: null,
              scan_enqueued: false,
              error: "Could not detect a supported ATS from this URL.",
            },
          ],
        });
      }),
    );

    renderWithProviders(<AppRoutes />, { initialEntries: ["/sources/new?mode=bulk"] });

    const textarea = await screen.findByLabelText("Career page URLs (one per line)");
    await user.type(
      textarea,
      "https://apply.workable.com/acme-cloud\nhttps://alpentech.jobs.personio.de/xml\nhttps://unknown.example.com/careers",
    );

    await user.click(screen.getByRole("button", { name: "Every 3 hours" }));
    await user.click(screen.getByRole("button", { name: /Detect & import 3 sources/i }));

    await waitFor(() => {
      expect(bulkPayload).toEqual({
        urls: [
          "https://apply.workable.com/acme-cloud",
          "https://alpentech.jobs.personio.de/xml",
          "https://unknown.example.com/careers",
        ],
        scan_interval_minutes: 180,
        enabled: true,
        enqueue_initial_scan: true,
      });
    });

    expect(await screen.findByText("Import Summary")).toBeInTheDocument();
    expect(screen.getByText("2 created")).toBeInTheDocument();
    expect(screen.getByText("1 failed")).toBeInTheDocument();
    expect(screen.getByText("Acme Cloud")).toBeInTheDocument();
    expect(screen.getByText("AlpenTech")).toBeInTheDocument();
    expect(
      screen.getByText("Could not detect a supported ATS from this URL."),
    ).toBeInTheDocument();
  });

  it("updates periodic schedule across all job sources from SourcesPage dialog", async () => {
    const user = userEvent.setup();
    let schedulePayload: Record<string, unknown> | null = null;

    server.use(
      http.get("/api/v1/sources", () =>
        HttpResponse.json({
          items: [],
          total: 0,
          page: 1,
          size: 20,
          pages: 0,
        }),
      ),
      http.patch("/api/v1/sources/schedule", async ({ request }) => {
        schedulePayload = (await request.json()) as Record<string, unknown>;
        return HttpResponse.json({
          updated_count: 5,
          scan_interval_minutes: 60,
        });
      }),
    );

    renderWithProviders(<AppRoutes />, { initialEntries: ["/sources"] });

    await user.click(await screen.findByRole("button", { name: /Schedule all/i }));
    expect(
      await screen.findByRole("heading", { name: "Periodic Schedule for All Sources" }),
    ).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Every 1 hour" }));
    await user.click(screen.getByRole("button", { name: "Apply schedule" }));

    await waitFor(() => {
      expect(schedulePayload).toEqual({
        scan_interval_minutes: 60,
        only_enabled: false,
      });
    });
  });

  it("configures an extended ats-scrapers provider manually with dynamic fields", async () => {
    const user = userEvent.setup();
    const createdPayloads: Array<Record<string, unknown>> = [];

    server.use(
      http.get("/api/v1/companies", () =>
        HttpResponse.json({ items: [], total: 0, page: 1, size: 100, pages: 0 }),
      ),
      http.post("/api/v1/sources", async ({ request }) => {
        const body = (await request.json()) as Record<string, unknown>;
        createdPayloads.push(body);
        return HttpResponse.json(
          {
            id: "aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa",
            company_id: null,
            provider_kind: body.provider_kind,
            provider_key: "nvidia:domain=nvidia.com",
            display_name: "Nvidia (eightfold)",
            careers_url: null,
            config: body.config,
            enabled: true,
            scan_interval_minutes: 360,
            next_scan_at: null,
            last_scan_started_at: null,
            last_success_at: null,
            last_error_at: null,
            last_error: null,
            consecutive_failures: 0,
            last_posting_count: null,
            created_at: "2026-12-22T00:00:00Z",
            updated_at: "2026-12-22T00:00:00Z",
          },
          { status: 201 },
        );
      }),
      http.post("/api/v1/sources/aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa/scan", () =>
        HttpResponse.json({
          source_id: "aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa",
          enqueued: true,
          message: "Scan task enqueued.",
        }),
      ),
      http.get("/api/v1/sources/aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa", () =>
        HttpResponse.json({
          id: "aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa",
          company_id: null,
          provider_kind: "eightfold",
          provider_key: "nvidia:domain=nvidia.com",
          display_name: "Nvidia (eightfold)",
          careers_url: null,
          config: { target: "nvidia", options: { domain: "nvidia.com" }, include_descriptions: true },
          enabled: true,
          scan_interval_minutes: 360,
          next_scan_at: null,
          last_scan_started_at: null,
          last_success_at: null,
          last_error_at: null,
          last_error: null,
          consecutive_failures: 0,
          last_posting_count: null,
          created_at: "2026-12-22T00:00:00Z",
          updated_at: "2026-12-22T00:00:00Z",
        }),
      ),
      http.get("/api/v1/sources/aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa/runs", () =>
        HttpResponse.json({ items: [], total: 0, page: 1, size: 15, pages: 0 }),
      ),
    );

    renderWithProviders(<AppRoutes />, { initialEntries: ["/sources/new?mode=manual"] });

    const providerSelect = await screen.findByLabelText("ATS Provider");
    await user.selectOptions(providerSelect, "eightfold");

    await user.type(await screen.findByLabelText("Company / Board slug"), "nvidia");
    await user.type(screen.getByLabelText("Company domain (optional)"), "nvidia.com");
    await user.click(screen.getByRole("button", { name: "Create source" }));

    await waitFor(() => {
      expect(createdPayloads).toHaveLength(1);
      expect(createdPayloads[0]).toMatchObject({
        provider_kind: "eightfold",
        config: {
          target: "nvidia",
          options: { domain: "nvidia.com" },
          include_descriptions: true,
        },
      });
    });
  });

  it("configures a single-company career site (Apple) without requiring a target slug", async () => {
    const user = userEvent.setup();
    const createdPayloads: Array<Record<string, unknown>> = [];

    server.use(
      http.get("/api/v1/companies", () =>
        HttpResponse.json({ items: [], total: 0, page: 1, size: 100, pages: 0 }),
      ),
      http.post("/api/v1/sources", async ({ request }) => {
        const body = (await request.json()) as Record<string, unknown>;
        createdPayloads.push(body);
        return HttpResponse.json(
          {
            id: "bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb",
            company_id: null,
            provider_kind: body.provider_kind,
            provider_key: "apple",
            display_name: "Apple Jobs",
            careers_url: null,
            config: { target: "apple", options: {}, include_descriptions: true },
            enabled: true,
            scan_interval_minutes: 360,
            next_scan_at: null,
            last_scan_started_at: null,
            last_success_at: null,
            last_error_at: null,
            last_error: null,
            consecutive_failures: 0,
            last_posting_count: null,
            created_at: "2026-12-22T00:00:00Z",
            updated_at: "2026-12-22T00:00:00Z",
          },
          { status: 201 },
        );
      }),
      http.post("/api/v1/sources/bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb/scan", () =>
        HttpResponse.json({
          source_id: "bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb",
          enqueued: true,
          message: "Scan task enqueued.",
        }),
      ),
      http.get("/api/v1/sources/bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb", () =>
        HttpResponse.json({
          id: "bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb",
          company_id: null,
          provider_kind: "apple",
          provider_key: "apple",
          display_name: "Apple Jobs",
          careers_url: null,
          config: { target: "apple", options: {}, include_descriptions: true },
          enabled: true,
          scan_interval_minutes: 360,
          next_scan_at: null,
          last_scan_started_at: null,
          last_success_at: null,
          last_error_at: null,
          last_error: null,
          consecutive_failures: 0,
          last_posting_count: null,
          created_at: "2026-12-22T00:00:00Z",
          updated_at: "2026-12-22T00:00:00Z",
        }),
      ),
      http.get("/api/v1/sources/bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb/runs", () =>
        HttpResponse.json({ items: [], total: 0, page: 1, size: 15, pages: 0 }),
      ),
    );

    renderWithProviders(<AppRoutes />, { initialEntries: ["/sources/new?mode=manual"] });

    const providerSelect = await screen.findByLabelText("ATS Provider");
    await screen.findByRole("option", { name: "Apple Jobs" });
    await user.selectOptions(providerSelect, "apple");

    expect(
      await screen.findByText(/Single-source scraper — fetches all public openings automatically/i),
    ).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Create source" }));

    await waitFor(() => {
      expect(createdPayloads).toHaveLength(1);
      expect(createdPayloads[0]).toMatchObject({
        provider_kind: "apple",
        config: {
          options: {},
          include_descriptions: true,
        },
      });
    });
  });
});
