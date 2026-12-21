import { screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { http, HttpResponse } from "msw";
import { beforeEach, describe, expect, it } from "vitest";

import { setRefreshToken } from "@/api/auth-storage";
import { AppRoutes } from "@/App";
import { server } from "@/test/setup";
import { renderWithProviders } from "@/test/utils";

const COMPANY_ID = "55555555-5555-5555-5555-555555555555";

describe("Companies flows", () => {
  beforeEach(() => {
    setRefreshToken("valid-refresh");
    server.use(
      http.post("/api/v1/auth/refresh", () =>
        HttpResponse.json({
          token_type: "bearer",
          access_token: "acc-token",
          refresh_token: "valid-refresh-2",
          access_token_expires_at: "2026-12-22T01:00:00Z",
          refresh_token_expires_at: "2027-01-05T00:00:00Z",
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
  });

  it("displays company details and adds an alias", async () => {
    const user = userEvent.setup();
    const aliases: Array<{ id: string; company_id: string; alias: string; alias_normalized: string }> =
      [];

    server.use(
      http.get(`/api/v1/companies/${COMPANY_ID}`, () =>
        HttpResponse.json({
          id: COMPANY_ID,
          name: "Meta Platforms",
          normalized_name: "meta platforms",
          website_domain: "meta.com",
          careers_url: "https://metacareers.com",
          logo_url: "https://meta.com/apple-touch-icon.png",
          notes: null,
          aliases: [...aliases],
          created_at: "2026-12-21T21:00:00Z",
          updated_at: "2026-12-21T21:00:00Z",
        }),
      ),
      http.get("/api/v1/sources", () =>
        HttpResponse.json({ items: [], total: 0, page: 1, size: 50, pages: 0 }),
      ),
      http.post(`/api/v1/companies/${COMPANY_ID}/aliases`, async ({ request }) => {
        const body = (await request.json()) as { alias: string };
        const created = {
          id: "66666666-6666-6666-6666-666666666666",
          company_id: COMPANY_ID,
          alias: body.alias,
          alias_normalized: body.alias.toLowerCase(),
        };
        aliases.push(created);
        return HttpResponse.json(created, { status: 201 });
      }),
    );

    renderWithProviders(<AppRoutes />, { initialEntries: [`/companies/${COMPANY_ID}`] });

    expect(await screen.findByRole("heading", { name: "Meta Platforms" })).toBeInTheDocument();
    expect(screen.getByAltText("Meta Platforms logo")).toHaveAttribute(
      "src",
      "https://meta.com/apple-touch-icon.png",
    );

    await user.type(screen.getByLabelText("New alias"), "Facebook");
    await user.click(screen.getByRole("button", { name: "Add" }));

    await waitFor(() => {
      expect(screen.getByText("Facebook")).toBeInTheDocument();
    });
  });
});
