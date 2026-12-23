import createClient, { type Middleware } from "openapi-fetch";

import type { paths } from "../../openapi/schema";
import {
  clearSessionTokens,
  getAccessToken,
  notifySessionExpired,
  setAccessToken,
} from "./auth-storage";
import { ApiRequestError, toUiError } from "@/lib/errors";

const configuredApiUrl = (import.meta.env.VITE_API_URL ?? "").trim().replace(/\/+$/, "");

export function getApiBaseUrl(): string {
  if (configuredApiUrl) {
    return configuredApiUrl;
  }
  return typeof window !== "undefined" ? window.location.origin : "";
}

const AUTH_SKIP_REFRESH_PATHS = new Set([
  "/api/v1/auth/login",
  "/api/v1/auth/refresh",
  "/health",
  "/ready",
]);

let inflightRefresh: Promise<string | null> | null = null;
let shouldNotifyOnRefreshFailure = false;

/**
 * Single-flight token refresh: concurrent 401s share one POST /api/v1/auth/refresh call
 * (authenticated via HttpOnly refresh cookie) so rotation never triggers false reuse detection.
 */
export async function refreshAccessTokenOnce(options?: {
  notifyOnFailure?: boolean;
}): Promise<string | null> {
  const notifyOnFailure = options?.notifyOnFailure ?? true;
  shouldNotifyOnRefreshFailure = shouldNotifyOnRefreshFailure || notifyOnFailure;

  if (inflightRefresh) {
    return inflightRefresh;
  }

  inflightRefresh = (async () => {
    try {
      const baseUrl = getApiBaseUrl();
      const response = await fetch(`${baseUrl}/api/v1/auth/refresh`, {
        method: "POST",
        credentials: "include",
      });

      if (!response.ok) {
        if (shouldNotifyOnRefreshFailure) {
          notifySessionExpired();
        } else {
          clearSessionTokens();
        }
        return null;
      }

      const payload = (await response.json()) as {
        access_token: string;
      };
      setAccessToken(payload.access_token);
      return payload.access_token;
    } catch {
      return null;
    } finally {
      inflightRefresh = null;
      shouldNotifyOnRefreshFailure = false;
    }
  })();

  return inflightRefresh;
}

const requestClones = new WeakMap<Request, Request>();

const authMiddleware: Middleware = {
  async onRequest({ request }) {
    const url = new URL(request.url, window.location.origin);
    if (!AUTH_SKIP_REFRESH_PATHS.has(url.pathname)) {
      const token = getAccessToken();
      if (token) {
        request.headers.set("Authorization", `Bearer ${token}`);
      }
      // Keep a clone in case we need to replay after a 401 refresh
      requestClones.set(request, request.clone());
    }
    return request;
  },

  async onResponse({ request, response }) {
    const url = new URL(request.url, window.location.origin);
    if (
      response.status !== 401 ||
      AUTH_SKIP_REFRESH_PATHS.has(url.pathname) ||
      request.headers.get("X-FitPath-Retried") === "1"
    ) {
      requestClones.delete(request);
      return response;
    }

    const cloned = requestClones.get(request);
    requestClones.delete(request);

    const newAccessToken = await refreshAccessTokenOnce();
    if (!newAccessToken || !cloned) {
      return response;
    }

    cloned.headers.set("Authorization", `Bearer ${newAccessToken}`);
    cloned.headers.set("X-FitPath-Retried", "1");
    return fetch(cloned);
  },
};

export const api = createClient<paths>({
  baseUrl: getApiBaseUrl(),
  credentials: "include",
  fetch: (input: Request) => globalThis.fetch(input),
});

api.use(authMiddleware);

export function unwrapOrThrow<T>(result: {
  data?: T;
  error?: unknown;
  response: Response;
}): T {
  if (result.error !== undefined || result.data === undefined) {
    throw new ApiRequestError(toUiError(result.error, result.response));
  }
  return result.data;
}
