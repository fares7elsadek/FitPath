import { screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { http, HttpResponse } from "msw";
import { beforeEach, describe, expect, it } from "vitest";

import { AppRoutes } from "@/App";
import { server } from "@/test/setup";
import { renderWithProviders } from "@/test/utils";

const JOB_ID = "77777777-7777-7777-7777-777777777777";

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

describe("Jobs & Filters flows", () => {
  beforeEach(() => {
    mockAuth();
  });

  it("renders Jobs list with decision tabs and navigates to job detail", async () => {
    const user = userEvent.setup();
    server.use(
      http.get("/api/v1/jobs/stats", () =>
        HttpResponse.json({
          total_open: 3,
          total_closed: 0,
          by_decision: { relevant: 1, needs_review: 1, rejected: 1, pending: 0 },
          top_rejection_rules: [{ rule: "experience", count: 1 }],
          new_today: 3,
          new_last_7_days: 3,
        }),
      ),
      http.get("/api/v1/jobs", () =>
        HttpResponse.json({
          items: [
            {
              id: JOB_ID,
              company_id: "88888888-8888-8888-8888-888888888888",
              company_name: "NavVis",
              company_logo_url: null,
              title: "Backend Engineer (Python)",
              seniority: null,
              work_mode: "hybrid",
              employment_type: "full_time",
              location_keys: ["city:berlin|DE"],
              countries: ["DE"],
              locations_raw: [{ raw: "Berlin, Germany", is_remote: false }],
              status: "open",
              posting_count: 2,
              is_repost: false,
              filter_decision: "relevant",
              has_override: false,
              override_decision: null,
              override_note: null,
              apply_url: "https://job-boards.eu.greenhouse.io/navvis/jobs/1",
              posting_url: "https://job-boards.eu.greenhouse.io/navvis/jobs/1",
              salary_min: null,
              salary_max: null,
              salary_currency: null,
              salary_interval: null,
              rule_results: [
                {
                  rule: "role_relevance",
                  outcome: "pass",
                  message: "Matches target role family: backend.",
                  evidence: "Backend Engineer (Python)",
                },
              ],
              extracted_facts: { min_years: 1, skills_required_languages: ["python"] },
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
      http.get(`/api/v1/jobs/${JOB_ID}`, () =>
        HttpResponse.json({
          id: JOB_ID,
          company_id: "88888888-8888-8888-8888-888888888888",
          company_name: "NavVis",
          company_logo_url: null,
          company_website_domain: "navvis.com",
          primary_posting_id: "99999999-9999-9999-9999-999999999999",
          title: "Backend Engineer (Python)",
          title_normalized: "backend engineer python",
          seniority: null,
          work_mode: "hybrid",
          employment_type: "full_time",
          department: "Engineering",
          location_keys: ["city:berlin|DE"],
          countries: ["DE"],
          locations_raw: [{ raw: "Berlin, Germany", is_remote: false }],
          status: "open",
          posting_count: 1,
          is_repost: false,
          filter_decision: "relevant",
          evaluation_decision: "relevant",
          override_decision: null,
          override_note: null,
          description_html: null,
          description_text: "Build Python APIs with visa sponsorship.",
          apply_url: "https://job-boards.eu.greenhouse.io/navvis/jobs/1",
          posting_url: "https://job-boards.eu.greenhouse.io/navvis/jobs/1",
          salary_min: null,
          salary_max: null,
          salary_currency: null,
          salary_interval: null,
          published_at: null,
          first_seen_at: "2026-12-22T10:00:00Z",
          last_seen_at: "2026-12-22T10:00:00Z",
          closed_at: null,
          evaluated_at: "2026-12-22T10:01:00Z",
          profile_version: 1,
          rules_version: 1,
          rule_results: [
            {
              rule: "location_and_work_mode",
              outcome: "pass",
              message: "Visa sponsorship supported.",
              evidence: "We provide visa sponsorship.",
            },
          ],
          extracted_facts: { min_years: 1, skills_required_languages: ["python"] },
          postings: [],
        }),
      ),
    );

    renderWithProviders(<AppRoutes />, { initialEntries: ["/jobs"] });

    expect(await screen.findByText("Backend Engineer (Python)")).toBeInTheDocument();
    expect(screen.getByText("2 sources")).toBeInTheDocument();

    await user.click(screen.getByRole("link", { name: "View Backend Engineer (Python)" }));
    expect(await screen.findByText("Rule Evaluation")).toBeInTheDocument();
    expect(screen.getByText("Visa sponsorship supported.")).toBeInTheDocument();
  });

  it("loads Filter Settings and runs a dry-run preview", async () => {
    const user = userEvent.setup();
    server.use(
      http.get("/api/v1/filters/profile", () =>
        HttpResponse.json({
          id: "aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa",
          user_id: "11111111-1111-1111-1111-111111111111",
          home_country_code: "EG",
          target_role_families: ["backend"],
          include_title_keywords: [],
          exclude_title_keywords: [],
          excluded_seniority: ["senior", "staff"],
          years_of_experience: 1,
          experience_tolerance_years: 1,
          known_skills: ["python", "fastapi"],
          known_languages: ["english", "arabic"],
          accepted_work_modes: ["remote", "hybrid", "onsite"],
          relocation_regions: ["EU", "UK"],
          excluded_employment_types: ["internship"],
          unknown_visa_policy: "needs_review",
          respect_remote_scope: true,
          version: 1,
          created_at: "2026-12-22T00:00:00Z",
          updated_at: "2026-12-22T00:00:00Z",
        }),
      ),
      http.get("/api/v1/filters/options", () =>
        HttpResponse.json({
          role_families: [{ id: "backend", label: "Backend Engineering" }],
          skills: [
            { id: "python", label: "Python", category: "language", implies: [] },
            { id: "fastapi", label: "FastAPI", category: "framework", implies: ["python"] },
          ],
          spoken_languages: [
            { id: "english", label: "English" },
            { id: "arabic", label: "Arabic" },
          ],
          countries: [{ code: "EG", name: "Egypt" }],
          relocation_regions: [{ code: "EU", label: "European Union (EU)" }],
          seniority_levels: [{ id: "senior", label: "Senior" }],
          work_modes: [{ id: "remote", label: "Remote" }],
          employment_types: [{ id: "internship", label: "Internship" }],
          unknown_visa_policies: [
            { id: "needs_review", label: "Mark as Needs Review" },
            { id: "reject", label: "Reject automatically" },
          ],
        }),
      ),
      http.get("/api/v1/filters/ai-models", () => HttpResponse.json({ items: [] })),
      http.post("/api/v1/filters/preview", () =>
        HttpResponse.json({
          evaluated_count: 10,
          counts: { relevant: 4, needs_review: 2, rejected: 4 },
          top_rejection_rules: [{ rule: "experience", count: 3 }],
          samples: { relevant: [], needs_review: [], rejected: [] },
        }),
      ),
    );

    renderWithProviders(<AppRoutes />, { initialEntries: ["/filters"] });

    expect(await screen.findByText("Job Filter Settings")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Run preview" }));

    await waitFor(() => {
      expect(screen.getByText("Top rejection reasons")).toBeInTheDocument();
    });
  });

  it("supports 1-click quick reject and top-bar bulk reject on JobsPage", async () => {
    const user = userEvent.setup();
    const JOB_ID_2 = "77777777-7777-7777-7777-777777777778";
    let singleRejected: { id: string; decision: string } | null = null;
    let bulkRejected: { job_ids: string[]; decision: string } | null = null;

    const makeJob = (id: string, title: string) => ({
      id,
      company_id: "88888888-8888-8888-8888-888888888888",
      company_name: "NavVis",
      company_logo_url: null,
      title,
      seniority: null,
      work_mode: "hybrid",
      employment_type: "full_time",
      location_keys: ["city:berlin|DE"],
      countries: ["DE"],
      locations_raw: [{ raw: "Berlin, Germany", is_remote: false }],
      status: "open",
      posting_count: 1,
      is_repost: false,
      filter_decision: "relevant",
      has_override: false,
      override_decision: null,
      override_note: null,
      apply_url: "https://job-boards.eu.greenhouse.io/navvis/jobs/1",
      posting_url: "https://job-boards.eu.greenhouse.io/navvis/jobs/1",
      salary_min: null,
      salary_max: null,
      salary_currency: null,
      salary_interval: null,
      rule_results: [],
      extracted_facts: {},
      first_seen_at: "2026-12-22T10:00:00Z",
      last_seen_at: "2026-12-22T10:00:00Z",
    });

    server.use(
      http.get("/api/v1/jobs/stats", () =>
        HttpResponse.json({
          total_open: 2,
          total_closed: 0,
          by_decision: { relevant: 2, needs_review: 0, rejected: 0, pending: 0 },
          top_rejection_rules: [],
          new_today: 2,
          new_last_7_days: 2,
        }),
      ),
      http.get("/api/v1/jobs", () =>
        HttpResponse.json({
          items: [
            makeJob(JOB_ID, "Backend Engineer (Python)"),
            makeJob(JOB_ID_2, "Platform Engineer (Go)"),
          ],
          total: 2,
          page: 1,
          size: 20,
          pages: 1,
        }),
      ),
      http.put(`/api/v1/jobs/${JOB_ID}/override`, async ({ request }) => {
        const body = (await request.json()) as { decision: string };
        singleRejected = { id: JOB_ID, decision: body.decision };
        return HttpResponse.json({
          job_id: JOB_ID,
          decision: body.decision,
          note: null,
          updated_at: "2026-12-22T10:05:00Z",
        });
      }),
      http.put("/api/v1/jobs/override/bulk", async ({ request }) => {
        const body = (await request.json()) as { job_ids: string[]; decision: string };
        bulkRejected = body;
        return HttpResponse.json({
          updated_count: body.job_ids.length,
          decision: body.decision,
        });
      }),
    );

    renderWithProviders(<AppRoutes />, { initialEntries: ["/jobs"] });

    expect(await screen.findByText("Backend Engineer (Python)")).toBeInTheDocument();

    // 1-click quick reject without opening job detail
    await user.click(screen.getByRole("button", { name: "Reject Backend Engineer (Python)" }));
    await waitFor(() => {
      expect(singleRejected).toEqual({ id: JOB_ID, decision: "rejected" });
    });

    // Multi-select + top-bar bulk reject
    await user.click(screen.getByLabelText("Select all rejectable jobs on this page"));
    const bulkBtn = await screen.findByRole("button", { name: /Reject selected \(2\)/i });
    await user.click(bulkBtn);

    await waitFor(() => {
      expect(bulkRejected).toEqual({
        job_ids: [JOB_ID, JOB_ID_2],
        decision: "rejected",
        note: null,
      });
    });
  });

  it("deletes all rejected jobs from the Rejected tab after confirmation", async () => {
    const user = userEvent.setup();
    let deleteCalled = false;

    server.use(
      http.get("/api/v1/jobs/stats", () =>
        HttpResponse.json({
          total_open: 2,
          total_closed: 1,
          by_decision: { relevant: 1, needs_review: 0, rejected: 1, pending: 0 },
          top_rejection_rules: [],
          new_today: 2,
          new_last_7_days: 2,
        }),
      ),
      http.get("/api/v1/jobs", ({ request }) => {
        const url = new URL(request.url);
        const decision = url.searchParams.get("decision");
        if (decision === "rejected" && !deleteCalled) {
          return HttpResponse.json({
            items: [
              {
                id: JOB_ID,
                company_id: "88888888-8888-8888-8888-888888888888",
                company_name: "NavVis",
                company_logo_url: null,
                title: "Account Executive",
                seniority: null,
                work_mode: "onsite",
                employment_type: "full_time",
                location_keys: ["city:berlin|DE"],
                countries: ["DE"],
                locations_raw: [{ raw: "Berlin, Germany", is_remote: false }],
                status: "open",
                posting_count: 1,
                is_repost: false,
                filter_decision: "rejected",
                has_override: false,
                override_decision: null,
                override_note: null,
                apply_url: "https://example.com/jobs/1",
                posting_url: "https://example.com/jobs/1",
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
          });
        }
        return HttpResponse.json({ items: [], total: 0, page: 1, size: 20, pages: 0 });
      }),
      http.delete("/api/v1/jobs/rejected", () => {
        deleteCalled = true;
        return HttpResponse.json({ deleted_jobs: 2, deleted_postings: 3 });
      }),
    );

    renderWithProviders(<AppRoutes />, { initialEntries: ["/jobs"] });

    // Button is hidden on Relevant tab
    await screen.findByRole("heading", { name: "Discovered Jobs" });
    expect(screen.queryByRole("button", { name: /Delete all rejected/i })).not.toBeInTheDocument();

    // Switch to Rejected tab
    await user.click(screen.getByRole("tab", { name: /Rejected/i }));
    expect(await screen.findByText("Account Executive")).toBeInTheDocument();

    // Open confirmation dialog and confirm
    await user.click(screen.getByRole("button", { name: /Delete all rejected/i }));
    expect(await screen.findByText("Delete all rejected jobs?")).toBeInTheDocument();
    const confirmButtons = screen.getAllByRole("button", { name: "Delete all rejected" });
    await user.click(confirmButtons[confirmButtons.length - 1]!);

    await waitFor(() => {
      expect(deleteCalled).toBe(true);
    });
    await waitFor(() => {
      expect(screen.queryByText("Account Executive")).not.toBeInTheDocument();
    });
  });

  it("displays Fitpathy approved tab, match percentage, rejected-by-Fitpathy flag, and AI card on detail", async () => {
    const user = userEvent.setup();
    const FITPATHY_JOB_ID = "99999999-9999-9999-9999-999999999999";

    server.use(
      http.get("/api/v1/filters/ai-status", () =>
        HttpResponse.json({
          enabled: true,
          agent_name: "Fitpathy",
          model_id: "gemini-2.5-flash-lite",
          batch_size: 10,
          pending_jobs: 3,
          batches_used_today: 2,
          daily_batch_limit: 400,
        }),
      ),
      http.get("/api/v1/jobs/stats", () =>
        HttpResponse.json({
          total_open: 2,
          total_closed: 0,
          by_decision: {
            approved_by_fitpathy: 1,
            relevant: 0,
            needs_review: 0,
            rejected: 1,
            pending: 0,
          },
          top_rejection_rules: [],
          new_today: 2,
          new_last_7_days: 2,
        }),
      ),
      http.get("/api/v1/jobs", ({ request }) => {
        const decision = new URL(request.url).searchParams.get("decision");
        if (decision === "approved_by_fitpathy") {
          return HttpResponse.json({
            items: [
              {
                id: FITPATHY_JOB_ID,
                company_id: null,
                company_name: "Stripe",
                company_logo_url: null,
                title: "Backend Python Engineer",
                seniority: null,
                work_mode: "remote",
                employment_type: "full_time",
                location_keys: ["remote:EU"],
                countries: ["DE"],
                locations_raw: [{ raw: "Remote (EU)" }],
                status: "open",
                posting_count: 1,
                is_repost: false,
                filter_decision: "approved_by_fitpathy",
                has_override: false,
                override_decision: null,
                override_note: null,
                ai_evaluation: {
                  agent_name: "Fitpathy",
                  model_id: "gemini-2.5-flash-lite",
                  prompt_version: 1,
                  stage1_decision: "needs_review",
                  decision: "approved_by_fitpathy",
                  match_percentage: 91,
                  reason: "Strong Python/FastAPI match with EU remote support.",
                  strengths: ["Python", "FastAPI"],
                  concerns: [],
                  evaluated_at: "2026-12-27T12:00:00Z",
                },
                apply_url: "https://stripe.com/jobs/1",
                posting_url: "https://stripe.com/jobs/1",
                salary_min: null,
                salary_max: null,
                salary_currency: null,
                salary_interval: null,
                rule_results: [],
                extracted_facts: {},
                first_seen_at: "2026-12-27T10:00:00Z",
                last_seen_at: "2026-12-27T10:00:00Z",
              },
            ],
            total: 1,
            page: 1,
            size: 20,
            pages: 1,
          });
        }
        return HttpResponse.json({ items: [], total: 0, page: 1, size: 20, pages: 0 });
      }),
      http.get(`/api/v1/jobs/${FITPATHY_JOB_ID}`, () =>
        HttpResponse.json({
          id: FITPATHY_JOB_ID,
          company_id: null,
          company_name: "Stripe",
          company_logo_url: null,
          company_website_domain: "stripe.com",
          primary_posting_id: null,
          title: "Backend Python Engineer",
          title_normalized: "backend python engineer",
          seniority: null,
          work_mode: "remote",
          employment_type: "full_time",
          department: "Engineering",
          location_keys: ["remote:EU"],
          countries: ["DE"],
          locations_raw: [{ raw: "Remote (EU)" }],
          status: "open",
          posting_count: 1,
          is_repost: false,
          filter_decision: "approved_by_fitpathy",
          evaluation_decision: "needs_review",
          override_decision: null,
          override_note: null,
          ai_evaluation: {
            agent_name: "Fitpathy",
            model_id: "gemini-2.5-flash-lite",
            prompt_version: 1,
            stage1_decision: "needs_review",
            decision: "approved_by_fitpathy",
            match_percentage: 91,
            reason: "Strong Python/FastAPI match with EU remote support.",
            strengths: ["Python", "FastAPI"],
            concerns: [],
            evaluated_at: "2026-12-27T12:00:00Z",
          },
          description_html: null,
          description_text: "Build Python APIs.",
          apply_url: "https://stripe.com/jobs/1",
          posting_url: "https://stripe.com/jobs/1",
          salary_min: null,
          salary_max: null,
          salary_currency: null,
          salary_interval: null,
          published_at: null,
          first_seen_at: "2026-12-27T10:00:00Z",
          last_seen_at: "2026-12-27T10:00:00Z",
          closed_at: null,
          evaluated_at: "2026-12-27T11:00:00Z",
          profile_version: 1,
          rules_version: 2,
          rule_results: [],
          extracted_facts: {},
          postings: [],
        }),
      ),
    );

    renderWithProviders(<AppRoutes />, {
      initialEntries: ["/jobs?decision=approved_by_fitpathy"],
    });

    expect(await screen.findByText("Backend Python Engineer")).toBeInTheDocument();
    expect(screen.getByText("91% match")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /Run Fitpathy \(3\)/i })).toBeInTheDocument();

    await user.click(screen.getByRole("link", { name: "Backend Python Engineer" }));
    expect(await screen.findByText("Fitpathy AI Evaluation")).toBeInTheDocument();
    expect(
      screen.getByText("Strong Python/FastAPI match with EU remote support."),
    ).toBeInTheDocument();
  });

  it("polls live Fitpathy progress from Running until completion like source scans", async () => {
    const user = userEvent.setup();
    let statusChecksAfterTrigger = 0;
    let triggered = false;

    server.use(
      http.get("/api/v1/filters/ai-status", () => {
        if (!triggered) {
          return HttpResponse.json({
            enabled: true,
            agent_name: "Fitpathy",
            model_id: "gemini-2.5-flash-lite",
            batch_size: 10,
            pending_jobs: 70,
            batches_used_today: 2,
            daily_batch_limit: 400,
            is_running: false,
            last_batch_status: null,
            last_batch_error: null,
            last_batch_at: null,
          });
        }
        statusChecksAfterTrigger += 1;
        if (statusChecksAfterTrigger === 1) {
          return HttpResponse.json({
            enabled: true,
            agent_name: "Fitpathy",
            model_id: "gemini-2.5-flash-lite",
            batch_size: 10,
            pending_jobs: 30,
            batches_used_today: 6,
            daily_batch_limit: 400,
            is_running: true,
            last_batch_status: "succeeded",
            last_batch_error: null,
            last_batch_at: "2026-12-27T12:01:00Z",
          });
        }
        return HttpResponse.json({
          enabled: true,
          agent_name: "Fitpathy",
          model_id: "gemini-2.5-flash-lite",
          batch_size: 10,
          pending_jobs: 0,
          batches_used_today: 9,
          daily_batch_limit: 400,
          is_running: false,
          last_batch_status: "succeeded",
          last_batch_error: null,
          last_batch_at: "2026-12-27T12:02:00Z",
        });
      }),
      http.post("/api/v1/filters/ai-evaluate", () => {
        triggered = true;
        return HttpResponse.json(
          { enqueued: true, message: "Fitpathy evaluation enqueued for 70 pending job(s)." },
          { status: 202 },
        );
      }),
      http.get("/api/v1/jobs/stats", () =>
        HttpResponse.json({
          total_open: 70,
          total_closed: 0,
          by_decision: {
            approved_by_fitpathy: triggered ? 40 : 0,
            relevant: 20,
            needs_review: triggered ? 30 : 50,
            rejected: 0,
            pending: 0,
          },
          top_rejection_rules: [],
          new_today: 70,
          new_last_7_days: 70,
        }),
      ),
      http.get("/api/v1/jobs", () =>
        HttpResponse.json({ items: [], total: 0, page: 1, size: 20, pages: 0 }),
      ),
    );

    renderWithProviders(<AppRoutes />, { initialEntries: ["/jobs"] });

    const runBtn = await screen.findByRole("button", { name: /Run Fitpathy \(70\)/i });
    await user.click(runBtn);

    // Immediately transitions to Running state with live progress banner
    expect(await screen.findByRole("button", { name: /Running Fitpathy/i })).toBeDisabled();
    expect(
      await screen.findByRole("progressbar", { name: "Fitpathy evaluation progress" }),
    ).toBeInTheDocument();

    // Intermediate poll shows live progress (40/70 evaluated, 30 left) while still running
    const progressTexts = await screen.findAllByText(/Evaluated 40 of 70/i, {}, { timeout: 6_000 });
    expect(progressTexts.length).toBeGreaterThan(0);

    // Next poll finishes at 0 pending and transitions cleanly to Up to date
    await waitFor(
      () => {
        expect(screen.getByRole("button", { name: /Fitpathy up to date/i })).toBeDisabled();
      },
      { timeout: 6_000 },
    );
  }, 15_000);

  it("manages multiple AI models (create, toggle, delete) in Filter Settings", async () => {
    const user = userEvent.setup();
    const models: Array<Record<string, unknown>> = [];

    server.use(
      http.get("/api/v1/filters/profile", () =>
        HttpResponse.json({
          id: "aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa",
          user_id: "11111111-1111-1111-1111-111111111111",
          home_country_code: "EG",
          target_role_families: ["backend"],
          include_title_keywords: [],
          exclude_title_keywords: [],
          excluded_seniority: ["senior"],
          years_of_experience: 1,
          experience_tolerance_years: 1,
          known_skills: ["python"],
          known_languages: ["english"],
          accepted_work_modes: ["remote"],
          relocation_regions: ["EU"],
          excluded_employment_types: ["internship"],
          unknown_visa_policy: "needs_review",
          respect_remote_scope: true,
          version: 1,
          created_at: "2026-12-22T00:00:00Z",
          updated_at: "2026-12-22T00:00:00Z",
        }),
      ),
      http.get("/api/v1/filters/options", () =>
        HttpResponse.json({
          role_families: [{ id: "backend", label: "Backend Engineering" }],
          skills: [{ id: "python", label: "Python", category: "language", implies: [] }],
          spoken_languages: [{ id: "english", label: "English" }],
          countries: [{ code: "EG", name: "Egypt" }],
          relocation_regions: [{ code: "EU", label: "European Union (EU)" }],
          seniority_levels: [{ id: "senior", label: "Senior" }],
          work_modes: [{ id: "remote", label: "Remote" }],
          employment_types: [{ id: "internship", label: "Internship" }],
          unknown_visa_policies: [{ id: "needs_review", label: "Mark as Needs Review" }],
        }),
      ),
      http.get("/api/v1/filters/ai-status", () =>
        HttpResponse.json({
          enabled: models.some((m) => m.enabled),
          agent_name: "Fitpathy",
          model_id: (models.find((m) => m.enabled)?.model_id as string | undefined) ?? null,
          batch_size: 10,
          pending_jobs: 0,
          batches_used_today: 0,
          daily_batch_limit: models.reduce(
            (sum, m) => sum + (m.enabled ? Number(m.max_requests_per_day) : 0),
            0,
          ),
          enabled_models_count: models.filter((m) => m.enabled).length,
          available_models_count: models.filter((m) => m.enabled).length,
        }),
      ),
      http.get("/api/v1/filters/ai-models", () => HttpResponse.json({ items: models })),
      http.post("/api/v1/filters/ai-models", async ({ request }) => {
        const body = (await request.json()) as Record<string, unknown>;
        const created = {
          id: "bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb",
          user_id: "11111111-1111-1111-1111-111111111111",
          agent_name: body.agent_name ?? "Fitpathy",
          provider: body.provider ?? "gemini",
          model_id: body.model_id,
          priority: body.priority ?? 1,
          enabled: body.enabled ?? true,
          api_key_preview: "AIza••••9876",
          jobs_batch_size: body.jobs_batch_size ?? 10,
          input_tokens_per_job: body.input_tokens_per_job ?? 700,
          output_tokens_per_job: body.output_tokens_per_job ?? 180,
          max_input_tokens: body.max_input_tokens ?? 16000,
          max_output_tokens: body.max_output_tokens ?? 4096,
          temperature: body.temperature ?? 0.1,
          approval_min_match_pct: body.approval_min_match_pct ?? 60,
          max_batches_per_run: body.max_batches_per_run ?? 5,
          min_seconds_between_requests: body.min_seconds_between_requests ?? 20,
          max_requests_per_day: body.max_requests_per_day ?? 400,
          batches_used_today: 0,
          remaining_requests_today: body.max_requests_per_day ?? 400,
          has_capacity: Boolean(body.enabled ?? true),
          created_at: "2026-12-28T10:00:00Z",
          updated_at: "2026-12-28T10:00:00Z",
        };
        models.push(created);
        return HttpResponse.json(created, { status: 201 });
      }),
      http.patch("/api/v1/filters/ai-models/:modelId", async ({ params, request }) => {
        const body = (await request.json()) as Record<string, unknown>;
        const target = models.find((m) => m.id === params.modelId);
        if (!target) return HttpResponse.json({ detail: "Not found" }, { status: 404 });
        Object.assign(target, body);
        target.has_capacity = Boolean(target.enabled);
        return HttpResponse.json(target);
      }),
      http.delete("/api/v1/filters/ai-models/:modelId", ({ params }) => {
        const idx = models.findIndex((m) => m.id === params.modelId);
        if (idx >= 0) models.splice(idx, 1);
        return new HttpResponse(null, { status: 204 });
      }),
    );

    renderWithProviders(<AppRoutes />, { initialEntries: ["/filters"] });

    expect(await screen.findByText("No AI models configured")).toBeInTheDocument();

    // Add first AI model
    await user.click(screen.getByRole("button", { name: /Add your first AI model/i }));
    await user.type(screen.getByLabelText(/API key/i), "AIzaSyMySuperSecretKey9876");
    await user.click(screen.getByRole("button", { name: "Add model" }));

    // Appears in pool with masked key preview and priority #1
    expect(await screen.findByText("AIza••••9876")).toBeInTheDocument();
    expect(screen.getByText("#1")).toBeInTheDocument();

    // Delete model with confirmation
    await user.click(screen.getByRole("button", { name: "Delete gemini-2.5-flash-lite" }));
    expect(await screen.findByText("Delete AI model?")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Delete model" }));

    expect(await screen.findByText("No AI models configured")).toBeInTheDocument();
  });
});
