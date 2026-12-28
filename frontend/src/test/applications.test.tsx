import { screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { http, HttpResponse } from "msw";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { AppRoutes } from "@/App";
import { server } from "@/test/setup";
import { renderWithProviders } from "@/test/utils";

const APP_ID = "bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb";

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

describe("Applications & RenderCV Studio flows", () => {
  beforeEach(() => {
    mockAuth();
  });

  it("displays rendered [job_description] prompt, saves CV YAML, and marks application as Applied", async () => {
    const user = userEvent.setup();
    let currentStatus = "preparing";

    server.use(
      http.get(`/api/v1/applications/${APP_ID}`, () =>
        HttpResponse.json({
          id: APP_ID,
          job_id: "77777777-7777-7777-7777-777777777777",
          company_id: null,
          company_name: "NavVis",
          company_logo_url: null,
          job_title: "Backend Engineer",
          job_url: "https://job-boards.eu.greenhouse.io/navvis/jobs/1",
          location_summary: "Berlin, Germany",
          work_mode: "hybrid",
          job_description: "Build Python and FastAPI backend services.",
          status: currentStatus,
          applied_at: currentStatus === "applied" ? "2026-12-23T01:00:00Z" : null,
          next_follow_up_at: null,
          recruiter_name: null,
          recruiter_email: null,
          recruiter_url: null,
          salary_expected: null,
          salary_offered: null,
          notes: null,
          status_changed_at: "2026-12-23T00:00:00Z",
          created_at: "2026-12-23T00:00:00Z",
          updated_at: "2026-12-23T00:00:00Z",
          cv_document: {
            id: "cccccccc-cccc-cccc-cccc-cccccccccccc",
            application_id: APP_ID,
            doc_type: "cv",
            yaml_content: "cv:\n  name: Fares Elsadek\n",
            version: 1,
            last_generated_at: "2026-12-23T00:10:00Z",
            created_at: "2026-12-23T00:05:00Z",
            updated_at: "2026-12-23T00:10:00Z",
          },
          cover_letter_document: null,
          interviews: [],
          events: [
            {
              id: "dddddddd-dddd-dddd-dddd-dddddddddddd",
              application_id: APP_ID,
              event_type: "created",
              from_status: null,
              to_status: "preparing",
              message: "Started preparing application",
              created_at: "2026-12-23T00:00:00Z",
            },
          ],
        }),
      ),
      http.get(`/api/v1/applications/${APP_ID}/prompt`, () =>
        HttpResponse.json({
          application_id: APP_ID,
          rendered_prompt: "Tailor CV for NavVis:\nBuild Python and FastAPI backend services.",
          placeholders: ["[job_description]"],
        }),
      ),
      http.patch(`/api/v1/applications/${APP_ID}`, async ({ request }) => {
        const body = (await request.json()) as { status?: string };
        if (body.status) currentStatus = body.status;
        return HttpResponse.json({
          id: APP_ID,
          job_id: "77777777-7777-7777-7777-777777777777",
          company_id: null,
          company_name: "NavVis",
          company_logo_url: null,
          job_title: "Backend Engineer",
          job_url: "https://job-boards.eu.greenhouse.io/navvis/jobs/1",
          location_summary: "Berlin, Germany",
          work_mode: "hybrid",
          job_description: "Build Python and FastAPI backend services.",
          status: currentStatus,
          applied_at: "2026-12-23T01:00:00Z",
          next_follow_up_at: null,
          recruiter_name: null,
          recruiter_email: null,
          recruiter_url: null,
          salary_expected: null,
          salary_offered: null,
          notes: null,
          status_changed_at: "2026-12-23T01:00:00Z",
          created_at: "2026-12-23T00:00:00Z",
          updated_at: "2026-12-23T01:00:00Z",
          cv_document: null,
          cover_letter_document: null,
          interviews: [],
          events: [],
        });
      }),
    );

    renderWithProviders(<AppRoutes />, { initialEntries: [`/applications/${APP_ID}`] });

    expect(await screen.findByText("Step 1 — Copy AI Prompt")).toBeInTheDocument();
    expect(
      await screen.findByText(/Build Python and FastAPI backend services\./),
    ).toBeInTheDocument();
    expect(screen.getByLabelText("Cover Letter Text")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Save Cover Letter" })).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Mark as Applied" }));

    await waitFor(() => {
      expect(screen.getByLabelText("Application status")).toHaveValue("applied");
    });
  });

  it("loads Applications Board and shows cards per stage", async () => {
    server.use(
      http.get("/api/v1/applications/board", () =>
        HttpResponse.json({
          counts_by_status: {
            preparing: 0,
            applied: 1,
            screening: 0,
            assessment: 0,
            interview: 0,
            final_interview: 0,
            offer: 0,
            hired: 0,
            rejected: 0,
            withdrawn: 0,
            ghosted: 0,
            archived: 0,
          },
          total_active: 1,
          total_applied_ever: 1,
          overdue_follow_ups: 0,
          upcoming_interviews: 0,
          items: [
            {
              id: APP_ID,
              job_id: null,
              company_id: null,
              company_name: "adjoe",
              company_logo_url: null,
              job_title: "Junior Go Backend Developer",
              job_url: null,
              location_summary: "Hamburg",
              work_mode: "hybrid",
              status: "applied",
              applied_at: "2026-12-23T00:00:00Z",
              next_follow_up_at: null,
              recruiter_name: null,
              salary_expected: null,
              salary_offered: null,
              has_cv_yaml: true,
              has_cover_letter_yaml: true,
              cv_last_generated_at: "2026-12-23T00:00:00Z",
              cover_letter_last_generated_at: "2026-12-23T00:00:00Z",
              interview_count: 1,
              status_changed_at: "2026-12-23T00:00:00Z",
              created_at: "2026-12-23T00:00:00Z",
              updated_at: "2026-12-23T00:00:00Z",
            },
          ],
        }),
      ),
      http.get("/api/v1/applications", () =>
        HttpResponse.json({ items: [], total: 0, page: 1, size: 20, pages: 0 }),
      ),
    );

    renderWithProviders(<AppRoutes />, { initialEntries: ["/applications"] });

    expect(await screen.findByText("Junior Go Backend Developer")).toBeInTheDocument();
    expect(screen.getByText("1 round")).toBeInTheDocument();
  });

  it("fetches details from a job URL and falls back gracefully to manual input when blocked", async () => {
    const user = userEvent.setup();
    server.use(
      http.get("/api/v1/applications/board", () =>
        HttpResponse.json({
          counts_by_status: {},
          total_active: 0,
          total_applied_ever: 0,
          overdue_follow_ups: 0,
          upcoming_interviews: 0,
          items: [],
        }),
      ),
      http.get("/api/v1/applications", () =>
        HttpResponse.json({ items: [], total: 0, page: 1, size: 20, pages: 0 }),
      ),
      http.post("/api/v1/applications/extract-url", async ({ request }) => {
        const body = (await request.json()) as { url: string };
        if (body.url.includes("linkedin.com")) {
          return HttpResponse.json({
            fetched: false,
            partial: false,
            source_method: "failed",
            job_url: body.url,
            company_name: null,
            job_title: null,
            location_summary: null,
            work_mode: null,
            job_description: "",
            warning:
              "LinkedIn blocked automated access — please enter the company name, job title, and job description manually below.",
          });
        }
        return HttpResponse.json({
          fetched: true,
          partial: false,
          source_method: "json_ld",
          job_url: body.url,
          company_name: "Stripe",
          job_title: "Backend Engineer",
          location_summary: "Dublin, IE",
          work_mode: "remote",
          job_description: "Build global payment infrastructure.",
          warning: null,
        });
      }),
    );

    renderWithProviders(<AppRoutes />, { initialEntries: ["/applications"] });

    const addButtons = await screen.findAllByRole("button", { name: /Add from link \/ manual/i });
    await user.click(addButtons[0]!);

    // 1. Successful career page fetch auto-fills form
    const urlInput = await screen.findByLabelText("Job URL");
    await user.type(urlInput, "https://stripe.com/jobs/backend");
    await user.click(screen.getByRole("button", { name: "Fetch details" }));

    await waitFor(() => {
      expect(screen.getByLabelText("Company")).toHaveValue("Stripe");
      expect(screen.getByLabelText("Job title")).toHaveValue("Backend Engineer");
    });

    // 2. LinkedIn blocked -> shows manual entry warning without crashing
    await user.clear(urlInput);
    await user.type(urlInput, "https://www.linkedin.com/jobs/view/12345");
    await user.click(screen.getByRole("button", { name: "Fetch details" }));

    expect(
      await screen.findByText(/LinkedIn blocked automated access/i),
    ).toBeInTheDocument();
  });

  it("downloads CV PDF and Cover Letter PDF strictly independently without cross-triggering or disabling the other", async () => {
    const user = userEvent.setup();
    const calledDocTypes: string[] = [];
    const cvGate: { resolve?: () => void } = {};

    const origCreateObjectURL = URL.createObjectURL;
    const origRevokeObjectURL = URL.revokeObjectURL;
    const createObjectURLMock = vi.fn(() => "blob:http://localhost/mock-pdf");
    const revokeObjectURLMock = vi.fn();
    URL.createObjectURL = createObjectURLMock;
    URL.revokeObjectURL = revokeObjectURLMock;
    const anchorClickSpy = vi
      .spyOn(HTMLAnchorElement.prototype, "click")
      .mockImplementation(() => {});

    try {
      server.use(
        http.get(`/api/v1/applications/${APP_ID}`, () =>
          HttpResponse.json({
            id: APP_ID,
            job_id: null,
            company_id: null,
            company_name: "Stripe",
            company_logo_url: null,
            job_title: "Backend Engineer",
            job_url: null,
            location_summary: "Berlin",
            work_mode: "hybrid",
            job_description: "Build APIs",
            status: "preparing",
            applied_at: null,
            next_follow_up_at: null,
            recruiter_name: null,
            recruiter_email: null,
            recruiter_url: null,
            salary_expected: null,
            salary_offered: null,
            notes: null,
            status_changed_at: "2026-12-23T00:00:00Z",
            created_at: "2026-12-23T00:00:00Z",
            updated_at: "2026-12-23T00:00:00Z",
            cv_document: {
              id: "cccccccc-cccc-cccc-cccc-cccccccccccc",
              application_id: APP_ID,
              doc_type: "cv",
              yaml_content: "cv:\n  name: Fares Elsadek\n",
              version: 1,
              last_generated_at: null,
              created_at: "2026-12-23T00:05:00Z",
              updated_at: "2026-12-23T00:05:00Z",
            },
            cover_letter_document: {
              id: "eeeeeeee-eeee-eeee-eeee-eeeeeeeeeeee",
              application_id: APP_ID,
              doc_type: "cover_letter",
              yaml_content: "Dear Hiring Team,\n\nI am excited to apply.",
              version: 1,
              last_generated_at: null,
              created_at: "2026-12-23T00:05:00Z",
              updated_at: "2026-12-23T00:05:00Z",
            },
            interviews: [],
            events: [],
          }),
        ),
        http.get(`/api/v1/applications/${APP_ID}/prompt`, () =>
          HttpResponse.json({
            application_id: APP_ID,
            rendered_prompt: "Tailor CV for Stripe",
            placeholders: ["[job_description]"],
          }),
        ),
        http.post(`/api/v1/applications/${APP_ID}/documents/:docType/pdf`, async ({ params }) => {
          const docType = String(params.docType);
          calledDocTypes.push(docType);
          if (docType === "cv") {
            await new Promise<void>((resolve) => {
              cvGate.resolve = resolve;
            });
          }
          return new HttpResponse(new Blob(["%PDF-1.4 mock"], { type: "application/pdf" }), {
            status: 200,
            headers: {
              "Content-Type": "application/pdf",
              "X-Document-Filename":
                docType === "cv" ? "Fares_Backend_Stripe_CV.pdf" : "Fares_Backend_Stripe_CL.pdf",
            },
          });
        }),
      );

      renderWithProviders(<AppRoutes />, { initialEntries: [`/applications/${APP_ID}`] });

      const cvButton = await screen.findByRole("button", {
        name: "Generate & Download CV PDF",
      });
      const clButton = screen.getByRole("button", {
        name: "Generate & Download Cover Letter PDF",
      });

      // Trigger CV PDF download — CV enters loading state while Cover Letter remains enabled & untouched
      await user.click(cvButton);
      await waitFor(() => {
        expect(screen.getByRole("button", { name: "Generating CV…" })).toBeDisabled();
      });
      expect(clButton).toBeEnabled();
      expect(calledDocTypes).toEqual(["cv"]);

      // Finish CV download
      cvGate.resolve?.();
      await waitFor(() => {
        expect(
          screen.getByRole("button", { name: "Generate & Download CV PDF" }),
        ).toBeEnabled();
        expect(anchorClickSpy).toHaveBeenCalledTimes(1);
      });
      expect(calledDocTypes).toEqual(["cv"]);
      expect(screen.queryByRole("alert")).not.toBeInTheDocument();

      // Now trigger Cover Letter PDF download independently
      await user.click(clButton);
      await waitFor(() => {
        expect(calledDocTypes).toEqual(["cv", "cover_letter"]);
        expect(anchorClickSpy).toHaveBeenCalledTimes(2);
      });
      expect(screen.queryByRole("alert")).not.toBeInTheDocument();
    } finally {
      URL.createObjectURL = origCreateObjectURL;
      URL.revokeObjectURL = origRevokeObjectURL;
      anchorClickSpy.mockRestore();
    }
  });

  it("keeps CV dirty state isolated from Cover Letter and clears Unsaved after CV PDF generation", async () => {
    const user = userEvent.setup();
    const origCreateObjectURL = URL.createObjectURL;
    const origRevokeObjectURL = URL.revokeObjectURL;
    URL.createObjectURL = vi.fn(() => "blob:http://localhost/mock-pdf");
    URL.revokeObjectURL = vi.fn();
    const anchorClickSpy = vi
      .spyOn(HTMLAnchorElement.prototype, "click")
      .mockImplementation(() => {});

    try {
      server.use(
        http.get(`/api/v1/applications/${APP_ID}`, () =>
          HttpResponse.json({
            id: APP_ID,
            job_id: null,
            company_id: null,
            company_name: "Linear",
            company_logo_url: null,
            job_title: "Backend Engineer",
            job_url: null,
            location_summary: "Remote",
            work_mode: "remote",
            job_description: "Build APIs",
            status: "preparing",
            applied_at: null,
            next_follow_up_at: null,
            recruiter_name: null,
            recruiter_email: null,
            recruiter_url: null,
            salary_expected: null,
            salary_offered: null,
            notes: null,
            status_changed_at: "2026-12-23T00:00:00Z",
            created_at: "2026-12-23T00:00:00Z",
            updated_at: "2026-12-23T00:00:00Z",
            cv_document: {
              id: "cccccccc-cccc-cccc-cccc-cccccccccccc",
              application_id: APP_ID,
              doc_type: "cv",
              yaml_content: "cv:\n  name: Fares\n",
              version: 1,
              last_generated_at: null,
              created_at: "2026-12-23T00:05:00Z",
              updated_at: "2026-12-23T00:05:00Z",
            },
            cover_letter_document: {
              id: "eeeeeeee-eeee-eeee-eeee-eeeeeeeeeeee",
              application_id: APP_ID,
              doc_type: "cover_letter",
              yaml_content: "Dear Team,",
              version: 1,
              last_generated_at: null,
              created_at: "2026-12-23T00:05:00Z",
              updated_at: "2026-12-23T00:05:00Z",
            },
            interviews: [],
            events: [],
          }),
        ),
        http.get(`/api/v1/applications/${APP_ID}/prompt`, () =>
          HttpResponse.json({
            application_id: APP_ID,
            rendered_prompt: "Tailor CV",
            placeholders: ["[job_description]"],
          }),
        ),
        http.post(`/api/v1/applications/${APP_ID}/documents/cv/pdf`, () =>
          new HttpResponse(new Blob(["%PDF-1.4"], { type: "application/pdf" }), {
            status: 200,
            headers: {
              "Content-Type": "application/pdf",
              "X-Document-Filename": "CV.pdf",
            },
          }),
        ),
      );

      renderWithProviders(<AppRoutes />, { initialEntries: [`/applications/${APP_ID}`] });

      const cvInput = await screen.findByLabelText("CV YAML");
      const clInput = screen.getByLabelText("Cover Letter Text");

      await user.type(cvInput, "  location: Berlin");
      await user.type(clInput, " Excited to apply.");

      expect(screen.getAllByText("Unsaved")).toHaveLength(2);

      await user.click(screen.getByRole("button", { name: "Generate & Download CV PDF" }));

      // Only CV's Unsaved badge clears; Cover Letter remains Unsaved
      await waitFor(() => {
        expect(screen.getAllByText("Unsaved")).toHaveLength(1);
      });
    } finally {
      URL.createObjectURL = origCreateObjectURL;
      URL.revokeObjectURL = origRevokeObjectURL;
      anchorClickSpy.mockRestore();
    }
  });
});
