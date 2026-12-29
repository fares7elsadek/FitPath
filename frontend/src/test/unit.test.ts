import { http, HttpResponse } from "msw";
import { describe, expect, it } from "vitest";

import { getAccessToken } from "@/api/auth-storage";
import { refreshAccessTokenOnce } from "@/api/client";
import { toUiError } from "@/lib/errors";
import {
  formatCompactRelativeTime,
  formatDurationMs,
  formatInterval,
  isoToLocalDatetimeInput,
} from "@/lib/format";
import { getSourceHealth } from "@/lib/source-health";
import { server } from "@/test/setup";

describe("getSourceHealth", () => {
  it("classifies healthy, pending, degraded, paused, and disabled sources", () => {
    expect(
      getSourceHealth({
        enabled: true,
        consecutive_failures: 0,
        last_success_at: "2026-12-21T10:00:00Z",
        last_error: null,
      }).kind,
    ).toBe("healthy");

    expect(
      getSourceHealth({
        enabled: true,
        consecutive_failures: 0,
        last_success_at: null,
        last_error: null,
      }).kind,
    ).toBe("pending");

    expect(
      getSourceHealth({
        enabled: true,
        consecutive_failures: 2,
        last_success_at: "2026-12-21T10:00:00Z",
        last_error: "HTTP 503",
      }).kind,
    ).toBe("degraded");

    expect(
      getSourceHealth({
        enabled: false,
        consecutive_failures: 5,
        last_success_at: null,
        last_error: "HTTP 503",
      }).kind,
    ).toBe("paused");

    expect(
      getSourceHealth({
        enabled: false,
        consecutive_failures: 0,
        last_success_at: null,
        last_error: null,
      }).kind,
    ).toBe("disabled");
  });
});

describe("toUiError", () => {
  it("normalizes AppException JSON and Retry-After headers", () => {
    const res = new Response(null, {
      status: 429,
      headers: { "Retry-After": "900", "X-Request-ID": "req-abc" },
    });
    const err = toUiError({ error: "Account locked.", request_id: "req-abc" }, res);
    expect(err.status).toBe(429);
    expect(err.message).toBe("Account locked.");
    expect(err.retryAfterSeconds).toBe(900);
    expect(err.requestId).toBe("req-abc");
  });

  it("extracts field errors from FastAPI 422 validation payload", () => {
    const res = new Response(null, { status: 422 });
    const err = toUiError(
      { detail: [{ loc: ["body", "email"], msg: "value is not a valid email" }] },
      res,
    );
    expect(err.fieldErrors?.email).toBe("value is not a valid email");
  });
});

describe("formatters", () => {
  it("formats intervals and scan durations cleanly", () => {
    expect(formatInterval(15)).toBe("15m");
    expect(formatInterval(60)).toBe("1 hour");
    expect(formatInterval(360)).toBe("6 hours");
    expect(formatInterval(1440)).toBe("1 day");
    expect(formatDurationMs("2026-12-21T10:00:00.000Z", "2026-12-21T10:00:00.825Z")).toBe("825ms");
    expect(formatDurationMs("2026-12-21T10:00:00.000Z", "2026-12-21T10:00:03.500Z")).toBe("3.5s");
    expect(isoToLocalDatetimeInput(null)).toBe("");
    expect(isoToLocalDatetimeInput("not-a-date")).toBe("");
    const localFormatted = isoToLocalDatetimeInput("2026-12-21T10:30:00.000Z");
    expect(localFormatted).toMatch(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/);
    expect(new Date(localFormatted).toISOString()).toBe("2026-12-21T10:30:00.000Z");

    expect(formatCompactRelativeTime(null)).toBe("Never");
    expect(formatCompactRelativeTime("bad-date")).toBe("Invalid date");
    const fiveMinAgo = new Date(Date.now() - 5 * 60_000).toISOString();
    expect(formatCompactRelativeTime(fiveMinAgo)).toBe("5m ago");
    const twoHoursAhead = new Date(Date.now() + 2 * 3600_000).toISOString();
    expect(formatCompactRelativeTime(twoHoursAhead)).toBe("in 2h");
  });
});

describe("refreshAccessTokenOnce", () => {
  it("coalesces concurrent refresh attempts into a single cookie-authenticated request", async () => {
    let calls = 0;
    let bodyText = "";
    server.use(
      http.post("/api/v1/auth/refresh", async ({ request }) => {
        calls += 1;
        bodyText = await request.text();
        return HttpResponse.json({
          token_type: "bearer",
          access_token: "fresh-access",
          access_token_expires_at: "2026-12-22T01:00:00Z",
        });
      }),
    );

    const [t1, t2, t3] = await Promise.all([
      refreshAccessTokenOnce(),
      refreshAccessTokenOnce(),
      refreshAccessTokenOnce(),
    ]);

    expect(calls).toBe(1);
    expect(bodyText).toBe("");
    expect(t1).toBe("fresh-access");
    expect(t2).toBe("fresh-access");
    expect(t3).toBe("fresh-access");
    expect(getAccessToken()).toBe("fresh-access");
    expect(window.localStorage.length).toBe(0);
  });
});
