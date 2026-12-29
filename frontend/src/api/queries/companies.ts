import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";

import { api, unwrapOrThrow } from "@/api/client";
import type {
  Company,
  CompanyAlias,
  CreateCompanyRequest,
  PageCompany,
  UpdateCompanyRequest,
} from "@/api/types";
import { sourceKeys } from "./sources";

export interface CompanyListFilters {
  page?: number;
  size?: number;
  q?: string;
}

export const companyKeys = {
  all: ["companies"] as const,
  lists: () => [...companyKeys.all, "list"] as const,
  list: (filters: CompanyListFilters) => [...companyKeys.lists(), filters] as const,
  details: () => [...companyKeys.all, "detail"] as const,
  detail: (id: string) => [...companyKeys.details(), id] as const,
};

export function useCompaniesQuery(
  filters: CompanyListFilters = {},
  options?: { enabled?: boolean },
) {
  const query = {
    page: filters.page ?? 1,
    size: filters.size ?? 20,
    ...(filters.q && filters.q.trim() ? { q: filters.q.trim() } : {}),
  };

  return useQuery({
    queryKey: companyKeys.list(query),
    enabled: options?.enabled ?? true,
    queryFn: async (): Promise<PageCompany> => {
      const res = await api.GET("/api/v1/companies", { params: { query } });
      return unwrapOrThrow(res);
    },
    placeholderData: (prev) => prev,
  });
}

export function useCompanyQuery(companyId: string | undefined) {
  return useQuery({
    queryKey: companyKeys.detail(companyId ?? ""),
    enabled: Boolean(companyId),
    queryFn: async (): Promise<Company> => {
      const res = await api.GET("/api/v1/companies/{company_id}", {
        params: { path: { company_id: companyId! } },
      });
      return unwrapOrThrow(res);
    },
  });
}

export function useCreateCompanyMutation() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (body: CreateCompanyRequest): Promise<Company> => {
      const res = await api.POST("/api/v1/companies", { body });
      return unwrapOrThrow(res);
    },
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: companyKeys.all });
    },
  });
}

export function useUpdateCompanyMutation(companyId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (body: UpdateCompanyRequest): Promise<Company> => {
      const res = await api.PATCH("/api/v1/companies/{company_id}", {
        params: { path: { company_id: companyId } },
        body,
      });
      return unwrapOrThrow(res);
    },
    onSuccess: (updated) => {
      qc.setQueryData(companyKeys.detail(companyId), updated);
      void qc.invalidateQueries({ queryKey: companyKeys.lists() });
    },
  });
}

export function useDeleteCompanyMutation() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (companyId: string): Promise<void> => {
      const res = await api.DELETE("/api/v1/companies/{company_id}", {
        params: { path: { company_id: companyId } },
      });
      if (res.error !== undefined || !res.response.ok) {
        unwrapOrThrow(res);
      }
    },
    onSuccess: (_data, companyId) => {
      qc.removeQueries({ queryKey: companyKeys.detail(companyId) });
      void qc.invalidateQueries({ queryKey: companyKeys.lists() });
      void qc.invalidateQueries({ queryKey: sourceKeys.all });
    },
  });
}

export function useAddCompanyAliasMutation(companyId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (alias: string): Promise<CompanyAlias> => {
      const res = await api.POST("/api/v1/companies/{company_id}/aliases", {
        params: { path: { company_id: companyId } },
        body: { alias },
      });
      return unwrapOrThrow(res);
    },
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: companyKeys.detail(companyId) });
      void qc.invalidateQueries({ queryKey: companyKeys.lists() });
    },
  });
}

export function useDeleteCompanyAliasMutation(companyId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (aliasId: string): Promise<void> => {
      const res = await api.DELETE("/api/v1/companies/{company_id}/aliases/{alias_id}", {
        params: { path: { company_id: companyId, alias_id: aliasId } },
      });
      if (res.error !== undefined || !res.response.ok) {
        unwrapOrThrow(res);
      }
    },
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: companyKeys.detail(companyId) });
      void qc.invalidateQueries({ queryKey: companyKeys.lists() });
    },
  });
}
