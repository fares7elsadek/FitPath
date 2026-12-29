import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";

import { api, unwrapOrThrow } from "@/api/client";
import type {
  BulkCreateSourcesRequest,
  BulkCreateSourcesResponse,
  BulkUpdateScheduleRequest,
  BulkUpdateScheduleResponse,
  CreateSourceRequest,
  DetectedSource,
  JobSource,
  PageJobSource,
  PageScanRun,
  ProviderKind,
  SupportedProvidersResponse,
  TriggerScanResponse,
  UpdateSourceRequest,
} from "@/api/types";
import { companyKeys } from "./companies";

export interface SourceListFilters {
  page?: number;
  size?: number;
  enabled?: boolean;
  provider_kind?: ProviderKind;
  company_id?: string;
}

export interface RunsPageParams {
  page?: number;
  size?: number;
}

export const sourceKeys = {
  all: ["sources"] as const,
  providers: () => [...sourceKeys.all, "providers"] as const,
  lists: () => [...sourceKeys.all, "list"] as const,
  list: (filters: SourceListFilters) => [...sourceKeys.lists(), filters] as const,
  details: () => [...sourceKeys.all, "detail"] as const,
  detail: (id: string) => [...sourceKeys.details(), id] as const,
  runsAll: (id: string) => [...sourceKeys.all, "runs", id] as const,
  runs: (id: string, params: RunsPageParams) => [...sourceKeys.runsAll(id), params] as const,
};

export function useSupportedProvidersQuery() {
  return useQuery({
    queryKey: sourceKeys.providers(),
    queryFn: async (): Promise<SupportedProvidersResponse> => {
      const res = await api.GET("/api/v1/sources/providers");
      return unwrapOrThrow(res);
    },
    staleTime: 5 * 60_000,
    retry: false,
  });
}

export function useSourcesQuery(
  filters: SourceListFilters = {},
  options?: { refetchInterval?: number | false; enabled?: boolean },
) {
  const query = {
    page: filters.page ?? 1,
    size: filters.size ?? 20,
    ...(filters.enabled !== undefined ? { enabled: filters.enabled } : {}),
    ...(filters.provider_kind ? { provider_kind: filters.provider_kind } : {}),
    ...(filters.company_id ? { company_id: filters.company_id } : {}),
  };

  return useQuery({
    queryKey: sourceKeys.list(query),
    enabled: options?.enabled ?? true,
    queryFn: async (): Promise<PageJobSource> => {
      const res = await api.GET("/api/v1/sources", { params: { query } });
      return unwrapOrThrow(res);
    },
    placeholderData: (prev) => prev,
    refetchInterval: options?.refetchInterval,
  });
}

export function useSourceQuery(
  sourceId: string | undefined,
  options?: { refetchInterval?: number | false },
) {
  return useQuery({
    queryKey: sourceKeys.detail(sourceId ?? ""),
    enabled: Boolean(sourceId),
    queryFn: async (): Promise<JobSource> => {
      const res = await api.GET("/api/v1/sources/{source_id}", {
        params: { path: { source_id: sourceId! } },
      });
      return unwrapOrThrow(res);
    },
    refetchInterval: options?.refetchInterval,
  });
}

export function useSourceRunsQuery(
  sourceId: string | undefined,
  params: RunsPageParams = {},
  options?: { refetchInterval?: number | false },
) {
  const query = {
    page: params.page ?? 1,
    size: params.size ?? 15,
  };

  return useQuery({
    queryKey: sourceKeys.runs(sourceId ?? "", query),
    enabled: Boolean(sourceId),
    queryFn: async (): Promise<PageScanRun> => {
      const res = await api.GET("/api/v1/sources/{source_id}/runs", {
        params: { path: { source_id: sourceId! }, query },
      });
      return unwrapOrThrow(res);
    },
    placeholderData: (prev) => prev,
    refetchInterval: options?.refetchInterval,
  });
}

export function useDetectSourceMutation() {
  return useMutation({
    mutationFn: async (url: string): Promise<DetectedSource> => {
      const res = await api.POST("/api/v1/sources/detect", { body: { url } });
      return unwrapOrThrow(res);
    },
  });
}

export function useCreateSourceMutation() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (body: CreateSourceRequest): Promise<JobSource> => {
      const res = await api.POST("/api/v1/sources", { body });
      return unwrapOrThrow(res);
    },
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: sourceKeys.all });
      void qc.invalidateQueries({ queryKey: companyKeys.all });
    },
  });
}

export function useUpdateSourceMutation() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (vars: {
      sourceId: string;
      body: UpdateSourceRequest;
    }): Promise<JobSource> => {
      const res = await api.PATCH("/api/v1/sources/{source_id}", {
        params: { path: { source_id: vars.sourceId } },
        body: vars.body,
      });
      return unwrapOrThrow(res);
    },
    onMutate: async (vars) => {
      if (typeof vars.body.enabled !== "boolean") return {};
      const nextEnabled = vars.body.enabled;
      await qc.cancelQueries({ queryKey: sourceKeys.lists() });
      await qc.cancelQueries({ queryKey: sourceKeys.detail(vars.sourceId) });

      const prevLists = qc.getQueriesData<PageJobSource>({ queryKey: sourceKeys.lists() });
      const prevDetail = qc.getQueryData<JobSource>(sourceKeys.detail(vars.sourceId));

      for (const [key, page] of prevLists) {
        if (!page) continue;
        if (!page.items.some((s) => s.id === vars.sourceId)) continue;
        qc.setQueryData<PageJobSource>(key, {
          ...page,
          items: page.items.map((s) =>
            s.id === vars.sourceId
              ? {
                  ...s,
                  enabled: nextEnabled,
                  ...(nextEnabled ? { consecutive_failures: 0 } : {}),
                }
              : s,
          ),
        });
      }

      if (prevDetail) {
        qc.setQueryData<JobSource>(sourceKeys.detail(vars.sourceId), {
          ...prevDetail,
          enabled: nextEnabled,
          ...(nextEnabled ? { consecutive_failures: 0 } : {}),
        });
      }

      return { prevLists, prevDetail };
    },
    onError: (_err, vars, ctx) => {
      if (ctx?.prevLists) {
        for (const [key, data] of ctx.prevLists) {
          qc.setQueryData(key, data);
        }
      }
      if (ctx?.prevDetail) {
        qc.setQueryData(sourceKeys.detail(vars.sourceId), ctx.prevDetail);
      }
    },
    onSuccess: (updated) => {
      qc.setQueryData(sourceKeys.detail(updated.id), updated);
      void qc.invalidateQueries({ queryKey: sourceKeys.lists() });
    },
  });
}

export function useDeleteSourceMutation() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (sourceId: string): Promise<void> => {
      const res = await api.DELETE("/api/v1/sources/{source_id}", {
        params: { path: { source_id: sourceId } },
      });
      if (res.error !== undefined || !res.response.ok) {
        unwrapOrThrow(res);
      }
    },
    onSuccess: (_data, sourceId) => {
      qc.removeQueries({ queryKey: sourceKeys.detail(sourceId) });
      void qc.invalidateQueries({ queryKey: sourceKeys.lists() });
    },
  });
}

export function useTriggerScanMutation() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (sourceId: string): Promise<TriggerScanResponse> => {
      const res = await api.POST("/api/v1/sources/{source_id}/scan", {
        params: { path: { source_id: sourceId } },
      });
      return unwrapOrThrow(res);
    },
    onSuccess: (_res, sourceId) => {
      void qc.invalidateQueries({ queryKey: sourceKeys.detail(sourceId) });
      void qc.invalidateQueries({ queryKey: sourceKeys.runsAll(sourceId) });
      void qc.invalidateQueries({ queryKey: sourceKeys.lists() });
    },
  });
}

export function useBulkCreateSourcesMutation() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (body: BulkCreateSourcesRequest): Promise<BulkCreateSourcesResponse> => {
      const res = await api.POST("/api/v1/sources/bulk", { body });
      return unwrapOrThrow(res);
    },
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: sourceKeys.all });
      void qc.invalidateQueries({ queryKey: companyKeys.all });
    },
  });
}

export function useBulkUpdateScheduleMutation() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (body: BulkUpdateScheduleRequest): Promise<BulkUpdateScheduleResponse> => {
      const res = await api.PATCH("/api/v1/sources/schedule", { body });
      return unwrapOrThrow(res);
    },
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: sourceKeys.all });
    },
  });
}
