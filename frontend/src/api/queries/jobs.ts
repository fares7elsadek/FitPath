import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";

import { api, unwrapOrThrow } from "@/api/client";
import type {
  BulkOverrideResponse,
  DeleteRejectedJobsResponse,
  FilterDecision,
  JobDetail,
  JobStats,
  JobStatus,
  OverrideResponse,
  PageJobSummary,
  UnmergeResponse,
} from "@/api/types";

export interface JobListFilters {
  page?: number;
  size?: number;
  decision?: FilterDecision;
  status?: JobStatus;
  company_id?: string;
  source_id?: string;
  work_mode?: string;
  country?: string;
  q?: string;
  rejected_by?: string;
  sort?: "newest" | "match" | "company" | "title";
}

export const jobKeys = {
  all: ["jobs"] as const,
  lists: () => [...jobKeys.all, "list"] as const,
  list: (filters: JobListFilters) => [...jobKeys.lists(), filters] as const,
  stats: () => [...jobKeys.all, "stats"] as const,
  details: () => [...jobKeys.all, "detail"] as const,
  detail: (id: string) => [...jobKeys.details(), id] as const,
};

export function useJobsQuery(filters: JobListFilters = {}) {
  const query = {
    page: filters.page ?? 1,
    size: filters.size ?? 20,
    ...(filters.decision ? { decision: filters.decision } : {}),
    ...(filters.status ? { status: filters.status } : {}),
    ...(filters.company_id ? { company_id: filters.company_id } : {}),
    ...(filters.source_id ? { source_id: filters.source_id } : {}),
    ...(filters.work_mode ? { work_mode: filters.work_mode } : {}),
    ...(filters.country ? { country: filters.country } : {}),
    ...(filters.q ? { q: filters.q } : {}),
    ...(filters.rejected_by ? { rejected_by: filters.rejected_by } : {}),
    ...(filters.sort ? { sort: filters.sort } : {}),
  };

  return useQuery({
    queryKey: jobKeys.list(query),
    queryFn: async (): Promise<PageJobSummary> => {
      const res = await api.GET("/api/v1/jobs", { params: { query } });
      return unwrapOrThrow(res);
    },
    placeholderData: (prev) => prev,
  });
}

export function useJobStatsQuery(options?: { refetchInterval?: number | false }) {
  return useQuery({
    queryKey: jobKeys.stats(),
    queryFn: async (): Promise<JobStats> => {
      const res = await api.GET("/api/v1/jobs/stats");
      return unwrapOrThrow(res);
    },
    refetchInterval: options?.refetchInterval,
  });
}

export function useJobDetailQuery(jobId: string | undefined) {
  return useQuery({
    queryKey: jobKeys.detail(jobId ?? ""),
    enabled: Boolean(jobId),
    queryFn: async (): Promise<JobDetail> => {
      const res = await api.GET("/api/v1/jobs/{job_id}", {
        params: { path: { job_id: jobId! } },
      });
      return unwrapOrThrow(res);
    },
  });
}

export function useSetJobOverrideMutation() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (vars: {
      jobId: string;
      decision: FilterDecision;
      note?: string | null;
    }): Promise<OverrideResponse> => {
      const res = await api.PUT("/api/v1/jobs/{job_id}/override", {
        params: { path: { job_id: vars.jobId } },
        body: { decision: vars.decision, note: vars.note ?? null },
      });
      return unwrapOrThrow(res);
    },
    onMutate: async (vars) => {
      await qc.cancelQueries({ queryKey: jobKeys.detail(vars.jobId) });
      await qc.cancelQueries({ queryKey: jobKeys.lists() });
      await qc.cancelQueries({ queryKey: jobKeys.stats() });

      const prevDetail = qc.getQueryData<JobDetail>(jobKeys.detail(vars.jobId));
      const prevLists = qc.getQueriesData<PageJobSummary>({ queryKey: jobKeys.lists() });
      const prevStats = qc.getQueryData<JobStats>(jobKeys.stats());

      let oldDecision: FilterDecision | undefined = prevDetail?.filter_decision;

      if (prevDetail) {
        qc.setQueryData<JobDetail>(jobKeys.detail(vars.jobId), {
          ...prevDetail,
          filter_decision: vars.decision,
          override_decision: vars.decision,
          override_note: vars.note ?? null,
        });
      }

      for (const [key, pageData] of prevLists) {
        if (!pageData) continue;
        const found = pageData.items.find((item) => item.id === vars.jobId);
        if (!found) continue;
        if (!oldDecision) oldDecision = found.filter_decision;

        const filterObj = key[2] as JobListFilters | undefined;
        const scopedDecision = filterObj?.decision;
        if (scopedDecision && scopedDecision !== vars.decision) {
          qc.setQueryData<PageJobSummary>(key, {
            ...pageData,
            total: Math.max(0, pageData.total - 1),
            items: pageData.items.filter((item) => item.id !== vars.jobId),
          });
        } else {
          qc.setQueryData<PageJobSummary>(key, {
            ...pageData,
            items: pageData.items.map((item) =>
              item.id === vars.jobId
                ? {
                    ...item,
                    filter_decision: vars.decision,
                    has_override: true,
                    override_decision: vars.decision,
                    override_note: vars.note ?? null,
                  }
                : item,
            ),
          });
        }
      }

      if (prevStats && oldDecision && oldDecision !== vars.decision) {
        const nextByDecision = { ...prevStats.by_decision };
        nextByDecision[oldDecision] = Math.max(0, (nextByDecision[oldDecision] ?? 1) - 1);
        nextByDecision[vars.decision] = (nextByDecision[vars.decision] ?? 0) + 1;
        qc.setQueryData<JobStats>(jobKeys.stats(), {
          ...prevStats,
          by_decision: nextByDecision,
        });
      }

      return { prevDetail, prevLists, prevStats };
    },
    onError: (_err, vars, ctx) => {
      if (ctx?.prevDetail) {
        qc.setQueryData(jobKeys.detail(vars.jobId), ctx.prevDetail);
      }
      if (ctx?.prevLists) {
        for (const [key, data] of ctx.prevLists) {
          qc.setQueryData(key, data);
        }
      }
      if (ctx?.prevStats) {
        qc.setQueryData(jobKeys.stats(), ctx.prevStats);
      }
    },
    onSuccess: (_data, vars) => {
      void qc.invalidateQueries({ queryKey: jobKeys.detail(vars.jobId) });
      void qc.invalidateQueries({ queryKey: jobKeys.lists() });
      void qc.invalidateQueries({ queryKey: jobKeys.stats() });
    },
  });
}

export function useBulkSetJobOverrideMutation() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (vars: {
      jobIds: string[];
      decision: FilterDecision;
      note?: string | null;
    }): Promise<BulkOverrideResponse> => {
      const res = await api.PUT("/api/v1/jobs/override/bulk", {
        body: {
          job_ids: vars.jobIds,
          decision: vars.decision,
          note: vars.note ?? null,
        },
      });
      return unwrapOrThrow(res);
    },
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: jobKeys.all });
    },
  });
}

export function useDeleteJobOverrideMutation() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (jobId: string): Promise<void> => {
      const res = await api.DELETE("/api/v1/jobs/{job_id}/override", {
        params: { path: { job_id: jobId } },
      });
      if (res.error !== undefined || !res.response.ok) {
        unwrapOrThrow(res);
      }
    },
    onSuccess: (_data, jobId) => {
      void qc.invalidateQueries({ queryKey: jobKeys.detail(jobId) });
      void qc.invalidateQueries({ queryKey: jobKeys.lists() });
      void qc.invalidateQueries({ queryKey: jobKeys.stats() });
    },
  });
}

export function useDeleteRejectedJobsMutation() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (vars?: { status?: JobStatus }): Promise<DeleteRejectedJobsResponse> => {
      const res = await api.DELETE("/api/v1/jobs/rejected", {
        params: vars?.status ? { query: { status: vars.status } } : undefined,
      });
      return unwrapOrThrow(res);
    },
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: jobKeys.all });
    },
  });
}

export function useUnmergePostingMutation() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (vars: { jobId: string; postingId: string }): Promise<UnmergeResponse> => {
      const res = await api.POST("/api/v1/jobs/{job_id}/postings/{posting_id}/unmerge", {
        params: { path: { job_id: vars.jobId, posting_id: vars.postingId } },
      });
      return unwrapOrThrow(res);
    },
    onSuccess: (_data, vars) => {
      void qc.invalidateQueries({ queryKey: jobKeys.detail(vars.jobId) });
      void qc.invalidateQueries({ queryKey: jobKeys.lists() });
      void qc.invalidateQueries({ queryKey: jobKeys.stats() });
    },
  });
}
