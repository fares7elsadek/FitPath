import { useQuery } from "@tanstack/react-query";

import { getApiBaseUrl } from "@/api/client";

export interface HealthResponse {
  status: string;
  detail?: string;
}

export const healthKeys = {
  liveness: ["system", "health"] as const,
  readiness: ["system", "ready"] as const,
};

export function useLivenessQuery() {
  return useQuery({
    queryKey: healthKeys.liveness,
    queryFn: async (): Promise<HealthResponse> => {
      const res = await fetch(`${getApiBaseUrl()}/health`);
      if (!res.ok) {
        return { status: "unhealthy" };
      }
      return (await res.json()) as HealthResponse;
    },
    refetchInterval: 30_000,
    retry: false,
  });
}

export function useReadinessQuery() {
  return useQuery({
    queryKey: healthKeys.readiness,
    queryFn: async (): Promise<HealthResponse & { ok: boolean }> => {
      const res = await fetch(`${getApiBaseUrl()}/ready`);
      const data = (await res.json().catch(() => ({ status: "unready" }))) as HealthResponse;
      return { ...data, ok: res.ok };
    },
    refetchInterval: 30_000,
    retry: false,
  });
}
