import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";

import { api, unwrapOrThrow } from "@/api/client";
import type {
  AIModel,
  AIModelListResponse,
  AIStatus,
  CreateAIModelRequest,
  FilterOptions,
  FilterPreview,
  FilterProfile,
  FilterProfilePayload,
  ReevaluateResponse,
  UpdateAIModelRequest,
} from "@/api/types";
import { jobKeys } from "./jobs";

export const filterKeys = {
  all: ["filters"] as const,
  profile: () => [...filterKeys.all, "profile"] as const,
  options: () => [...filterKeys.all, "options"] as const,
  aiStatus: () => [...filterKeys.all, "ai-status"] as const,
  aiModels: () => [...filterKeys.all, "ai-models"] as const,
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
      void qc.invalidateQueries({ queryKey: filterKeys.aiStatus() });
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
      void qc.invalidateQueries({ queryKey: filterKeys.aiStatus() });
    },
  });
}

export function useAIStatusQuery(options?: {
  refetchInterval?: number | false;
  enabled?: boolean;
}) {
  return useQuery({
    queryKey: filterKeys.aiStatus(),
    enabled: options?.enabled ?? true,
    staleTime: 15_000,
    retry: false,
    queryFn: async (): Promise<AIStatus> => {
      const res = await api.GET("/api/v1/filters/ai-status");
      return unwrapOrThrow(res);
    },
    refetchInterval: options?.refetchInterval,
  });
}

export function useTriggerAIEvaluateMutation() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (): Promise<ReevaluateResponse> => {
      const res = await api.POST("/api/v1/filters/ai-evaluate");
      return unwrapOrThrow(res);
    },
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: filterKeys.aiStatus() });
      void qc.invalidateQueries({ queryKey: filterKeys.aiModels() });
      void qc.invalidateQueries({ queryKey: jobKeys.all });
    },
  });
}

export function useAIModelsQuery() {
  return useQuery({
    queryKey: filterKeys.aiModels(),
    queryFn: async (): Promise<AIModelListResponse> => {
      const res = await api.GET("/api/v1/filters/ai-models");
      return unwrapOrThrow(res);
    },
  });
}

export function useCreateAIModelMutation() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (body: CreateAIModelRequest): Promise<AIModel> => {
      const res = await api.POST("/api/v1/filters/ai-models", { body });
      return unwrapOrThrow(res);
    },
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: filterKeys.aiModels() });
      void qc.invalidateQueries({ queryKey: filterKeys.aiStatus() });
    },
  });
}

export function useUpdateAIModelMutation() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async ({
      modelId,
      body,
    }: {
      modelId: string;
      body: UpdateAIModelRequest;
    }): Promise<AIModel> => {
      const res = await api.PATCH("/api/v1/filters/ai-models/{model_id}", {
        params: { path: { model_id: modelId } },
        body,
      });
      return unwrapOrThrow(res);
    },
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: filterKeys.aiModels() });
      void qc.invalidateQueries({ queryKey: filterKeys.aiStatus() });
    },
  });
}

export function useDeleteAIModelMutation() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (modelId: string): Promise<void> => {
      const res = await api.DELETE("/api/v1/filters/ai-models/{model_id}", {
        params: { path: { model_id: modelId } },
      });
      if (res.error) {
        unwrapOrThrow(res);
      }
    },
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: filterKeys.aiModels() });
      void qc.invalidateQueries({ queryKey: filterKeys.aiStatus() });
    },
  });
}
