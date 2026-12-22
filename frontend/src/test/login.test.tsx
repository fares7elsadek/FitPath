import { screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { http, HttpResponse } from "msw";
import { describe, expect, it } from "vitest";

import { AppRoutes } from "@/App";
import { server } from "@/test/setup";
import { renderWithProviders } from "@/test/utils";

describe("LoginPage", () => {
  it("shows uniform error on 401 and lockout banner on 429", async () => {
    const user = userEvent.setup();
    server.use(
      http.post("/api/v1/auth/login", () =>
        HttpResponse.json({ error: "Invalid email or password." }, { status: 401 }),
      ),
    );

    renderWithProviders(<AppRoutes />, { initialEntries: ["/login"] });

    await user.type(screen.getByLabelText("Email"), "fares@example.com");
    await user.type(screen.getByLabelText("Password"), "wrongpass");
    await user.click(screen.getByRole("button", { name: "Sign in" }));

    expect(await screen.findByRole("alert")).toHaveTextContent("Invalid email or password.");

    // Switch handler to 429 lockout with Retry-After
    server.use(
      http.post("/api/v1/auth/login", () =>
        HttpResponse.json(
          { error: "Account is temporarily locked." },
          { status: 429, headers: { "Retry-After": "900" } },
        ),
      ),
    );

    await user.click(screen.getByRole("button", { name: "Sign in" }));
    const alert = await screen.findByRole("alert");
    expect(alert).toHaveTextContent("Account is temporarily locked.");
    expect(alert).toHaveTextContent("15 minute(s)");
  });

  it("signs in and navigates to the dashboard", async () => {
    const user = userEvent.setup();
    server.use(
      http.post("/api/v1/auth/login", () =>
        HttpResponse.json({
          token_type: "bearer",
          access_token: "acc-123",
          access_token_expires_at: "2026-12-22T01:00:00Z",
          user: {
            id: "11111111-1111-1111-1111-111111111111",
            firstname: "Fares",
            lastname: "Elsadek",
            email: "fares@example.com",
            username: "fares",
          },
        }),
      ),
      http.get("/api/v1/sources", () =>
        HttpResponse.json({ items: [], total: 0, page: 1, size: 100, pages: 0 }),
      ),
      http.get("/api/v1/companies", () =>
        HttpResponse.json({ items: [], total: 0, page: 1, size: 1, pages: 0 }),
      ),
      http.get("/api/v1/jobs/stats", () =>
        HttpResponse.json({
          total_open: 0,
          total_closed: 0,
          by_decision: { relevant: 0, needs_review: 0, rejected: 0, pending: 0 },
          top_rejection_rules: [],
          new_today: 0,
          new_last_7_days: 0,
        }),
      ),
      http.get("/api/v1/applications/board", () =>
        HttpResponse.json({
          counts_by_status: { preparing: 0, applied: 0, interview: 0, hired: 0 },
          total_active: 0,
          total_applied_ever: 0,
          overdue_follow_ups: 0,
          upcoming_interviews: 0,
          items: [],
        }),
      ),
    );

    renderWithProviders(<AppRoutes />, { initialEntries: ["/login"] });

    await user.type(screen.getByLabelText("Email"), "fares@example.com");
    await user.type(screen.getByLabelText("Password"), "CorrectPassword123!");
    await user.click(screen.getByRole("button", { name: "Sign in" }));

    await waitFor(() => {
      expect(screen.getByRole("heading", { name: "Dashboard" })).toBeInTheDocument();
    });
    expect(window.localStorage.getItem("fitpath.refresh_token")).toBeNull();
  });
});
