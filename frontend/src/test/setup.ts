import "@testing-library/jest-dom/vitest";
import { cleanup } from "@testing-library/react";
import { http, HttpResponse } from "msw";
import { setupServer } from "msw/node";
import { afterAll, afterEach, beforeAll } from "vitest";

import { clearSessionTokens } from "@/api/auth-storage";
import { resetFitpathyRunnerStore } from "@/features/filters/useFitpathyRunner";

function createMemoryStorage(): Storage {
  const store = new Map<string, string>();
  return {
    get length() {
      return store.size;
    },
    clear() {
      store.clear();
    },
    getItem(key: string) {
      return store.has(key) ? (store.get(key) ?? null) : null;
    },
    key(index: number) {
      return Array.from(store.keys())[index] ?? null;
    },
    removeItem(key: string) {
      store.delete(key);
    },
    setItem(key: string, value: string) {
      store.set(key, String(value));
    },
  };
}

const memoryStorage = createMemoryStorage();
Object.defineProperty(window, "localStorage", {
  value: memoryStorage,
  writable: true,
  configurable: true,
});
Object.defineProperty(globalThis, "localStorage", {
  value: memoryStorage,
  writable: true,
  configurable: true,
});

if (typeof globalThis.ResizeObserver === "undefined") {
  class ResizeObserverStub {
    observe() {}
    unobserve() {}
    disconnect() {}
  }
  globalThis.ResizeObserver = ResizeObserverStub;
}

if (typeof window !== "undefined") {
  window.scrollTo = () => {};
}

export const server = setupServer(
  http.post("/api/v1/auth/refresh", () =>
    HttpResponse.json({ error: "Missing refresh token." }, { status: 401 }),
  ),
  http.get("/api/v1/jobs", () =>
    HttpResponse.json({ items: [], total: 0, page: 1, size: 20, pages: 0 }),
  ),
  http.get("/api/v1/filters/ai-status", () =>
    HttpResponse.json({
      enabled: false,
      agent_name: "Fitpathy",
      model_id: null,
      batch_size: 10,
      pending_jobs: 0,
      batches_used_today: 0,
      daily_batch_limit: 400,
    }),
  ),
  http.get("/api/v1/sources/providers", () =>
    HttpResponse.json({
      items: [
        {
          provider_kind: "greenhouse",
          display_name: "Greenhouse",
          implementation: "native",
          tier: 0,
          input_mode: "slug",
          config_fields: [],
        },
        {
          provider_kind: "lever",
          display_name: "Lever",
          implementation: "native",
          tier: 0,
          input_mode: "slug",
          config_fields: [],
        },
        {
          provider_kind: "ashby",
          display_name: "Ashby",
          implementation: "native",
          tier: 0,
          input_mode: "slug",
          config_fields: [],
        },
        {
          provider_kind: "workable",
          display_name: "Workable",
          implementation: "native",
          tier: 0,
          input_mode: "slug",
          config_fields: [],
        },
        {
          provider_kind: "recruitee",
          display_name: "Recruitee",
          implementation: "native",
          tier: 0,
          input_mode: "slug",
          config_fields: [],
        },
        {
          provider_kind: "teamtailor",
          display_name: "Teamtailor",
          implementation: "native",
          tier: 0,
          input_mode: "slug_or_url",
          config_fields: [],
        },
        {
          provider_kind: "smartrecruiters",
          display_name: "SmartRecruiters",
          implementation: "native",
          tier: 0,
          input_mode: "slug",
          config_fields: [],
        },
        {
          provider_kind: "personio",
          display_name: "Personio",
          implementation: "native",
          tier: 0,
          input_mode: "slug",
          config_fields: [],
        },
        {
          provider_kind: "workday",
          display_name: "Workday",
          implementation: "ats_scrapers",
          tier: 1,
          input_mode: "url",
          config_fields: [
            {
              name: "target",
              label: "Careers / Board URL",
              required: true,
              placeholder: "https://acme.wd5.myworkdayjobs.com/External",
              help_text: "Full myworkdayjobs.com career site URL.",
              field_type: "url",
            },
          ],
        },
        {
          provider_kind: "bamboohr",
          display_name: "BambooHR",
          implementation: "ats_scrapers",
          tier: 1,
          input_mode: "slug",
          config_fields: [
            {
              name: "target",
              label: "Company / Board slug",
              required: true,
              placeholder: "acme",
              help_text: "Subdomain from https://<slug>.bamboohr.com/careers.",
              field_type: "text",
            },
          ],
        },
        {
          provider_kind: "eightfold",
          display_name: "Eightfold AI",
          implementation: "ats_scrapers",
          category: "ats",
          tier: 1,
          input_mode: "slug",
          config_fields: [
            {
              name: "target",
              label: "Company / Board slug",
              required: true,
              placeholder: "nvidia",
              help_text: "Subdomain from https://<slug>.eightfold.ai.",
              field_type: "text",
            },
            {
              name: "domain",
              label: "Company domain (optional)",
              required: false,
              placeholder: "nvidia.com",
              help_text: "Eightfold PCSX domain parameter.",
              field_type: "text",
            },
          ],
        },
        {
          provider_kind: "apple",
          display_name: "Apple Jobs",
          implementation: "ats_scrapers",
          category: "company_site",
          tier: 3,
          input_mode: "none",
          config_fields: [],
        },
      ],
    }),
  ),
);

beforeAll(() => {
  server.listen({ onUnhandledRequest: "error" });
});

afterEach(() => {
  cleanup();
  server.resetHandlers();
  clearSessionTokens();
  resetFitpathyRunnerStore();
  window.localStorage.clear();
});

afterAll(() => {
  server.close();
});
