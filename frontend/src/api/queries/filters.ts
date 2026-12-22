import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";

import { api, unwrapOrThrow } from "@/api/client";
import type {
  FilterOptions,
  FilterPreview,
  FilterProfile,
  FilterProfilePayload,
  ReevaluateResponse,
} from "@/api/types";
import { jobKeys } from "./jobs";

export const filterKeys = {
  all: ["filters"] as const,
  profile: () => [...filterKeys.all, "profile"] as const,
  options: () => [...filterKeys.all, "options"] as const,
};

export function useFilterProfileQuery() {
  return useQuery({
    queryKey: filterKeys.profile(),
    queryFn: async (): Promise<FilterProfile> => {
      const res = await api.GET("/api/v1/filters/profile");
      return unwrapOrThrow(res);
    },
  });
}

export function useFilterOptionsQuery() {
  return useQuery({
    queryKey: filterKeys.options(),
    staleTime: 5 * 60_000,
    queryFn: async (): Promise<FilterOptions> => {
      const res = await api.GET("/api/v1/filters/options");
      return unwrapOrThrow(res);
    },
  });
}

export function useUpdateFilterProfileMutation() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (body: FilterProfilePayload): Promise<FilterProfile> => {
      const res = await api.PUT("/api/v1/filters/profile", { body });
      return unwrapOrThrow(res);
    },
    onSuccess: (updated) => {
      qc.setQueryData(filterKeys.profile(), updated);
      void qc.invalidateQueries({ queryKey: jobKeys.all });
    },
  });
}

export function usePreviewFilterProfileMutation() {
  return useMutation({
    mutationFn: async (body: FilterProfilePayload): Promise<FilterPreview> => {
      const res = await api.POST("/api/v1/filters/preview", { body });
      return unwrapOrThrow(res);
    },
  });
}

export function useTriggerReevaluateMutation() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (): Promise<ReevaluateResponse> => {
      const res = await api.POST("/api/v1/filters/reevaluate");
      return unwrapOrThrow(res);
    },
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: jobKeys.all });
    },
  });
}
