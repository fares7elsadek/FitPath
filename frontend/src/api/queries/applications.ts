import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";

import { api, unwrapOrThrow } from "@/api/client";
import type {
  ApplicationBoard,
  ApplicationDetail,
  ApplicationDocument,
  ApplicationEvent,
  ApplicationInterview,
  ApplicationSettings,
  ApplicationSettingsPayload,
  ApplicationStatus,
  CreateInterviewRequest,
  CreateManualApplicationRequest,
  DocumentType,
  ExtractJobUrlResponse,
  PageApplicationSummary,
  RenderedPrompt,
  StartFromJobResponse,
  UpdateApplicationRequest,
  UpdateInterviewRequest,
} from "@/api/types";
import { ApiRequestError, toUiError } from "@/lib/errors";
import { jobKeys } from "./jobs";

export interface ApplicationListFilters {
  page?: number;
  size?: number;
  status?: ApplicationStatus;
  q?: string;
  has_follow_up?: boolean;
  include_archived?: boolean;
  sort?: "updated" | "applied" | "follow_up" | "company";
}

export const applicationKeys = {
  all: ["applications"] as const,
  settings: () => [...applicationKeys.all, "settings"] as const,
  board: (includeClosed: boolean) => [...applicationKeys.all, "board", includeClosed] as const,
  lists: () => [...applicationKeys.all, "list"] as const,
  list: (filters: ApplicationListFilters) => [...applicationKeys.lists(), filters] as const,
  details: () => [...applicationKeys.all, "detail"] as const,
  detail: (id: string) => [...applicationKeys.details(), id] as const,
  prompt: (id: string) => [...applicationKeys.all, "prompt", id] as const,
};

function extractFilenameFromResponse(response: Response, fallback: string): string {
  const custom = response.headers.get("X-Document-Filename")?.trim();
  if (custom) return custom;
  const cd = response.headers.get("Content-Disposition") ?? "";
  const utf8Match = /filename\*=UTF-8''([^;\s]+)/i.exec(cd);
  if (utf8Match?.[1]) {
    try {
      return decodeURIComponent(utf8Match[1]);
    } catch {
      return utf8Match[1];
    }
  }
  const quotedMatch = /filename="([^"]+)"/i.exec(cd);
  if (quotedMatch?.[1]) return quotedMatch[1];
  const bareMatch = /filename=([^;\s]+)/i.exec(cd);
  return bareMatch?.[1] || fallback;
}

export function triggerBlobDownload(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  link.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function useApplicationSettingsQuery() {
  return useQuery({
    queryKey: applicationKeys.settings(),
    queryFn: async (): Promise<ApplicationSettings> => {
      const res = await api.GET("/api/v1/applications/settings");
      return unwrapOrThrow(res);
    },
  });
}

export function useUpdateApplicationSettingsMutation() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (body: ApplicationSettingsPayload): Promise<ApplicationSettings> => {
      const res = await api.PUT("/api/v1/applications/settings", { body });
      return unwrapOrThrow(res);
    },
    onSuccess: (updated) => {
      qc.setQueryData(applicationKeys.settings(), updated);
      void qc.invalidateQueries({ queryKey: applicationKeys.all });
    },
  });
}

export function useTestBaseCvPdfMutation() {
  return useMutation({
    mutationFn: async (yamlContent?: string): Promise<{ blob: Blob; filename: string }> => {
      const res = await api.POST("/api/v1/applications/settings/test-cv-pdf", {
        body: yamlContent ? { yaml_content: yamlContent } : undefined,
        parseAs: "blob",
      });
      if (res.error !== undefined || !res.response.ok || !(res.data instanceof Blob)) {
        throw new ApiRequestError(toUiError(res.error, res.response));
      }
      const filename = extractFilenameFromResponse(res.response, "Base_CV.pdf");
      return { blob: res.data, filename };
    },
  });
}

export function useApplicationsBoardQuery(
  includeClosed = false,
  options?: { refetchInterval?: number | false },
) {
  return useQuery({
    queryKey: applicationKeys.board(includeClosed),
    queryFn: async (): Promise<ApplicationBoard> => {
      const res = await api.GET("/api/v1/applications/board", {
        params: { query: { include_closed: includeClosed } },
      });
      return unwrapOrThrow(res);
    },
    refetchInterval: options?.refetchInterval,
  });
}

export function useApplicationsListQuery(filters: ApplicationListFilters = {}) {
  const query = {
    page: filters.page ?? 1,
    size: filters.size ?? 20,
    ...(filters.status ? { status: filters.status } : {}),
    ...(filters.q ? { q: filters.q } : {}),
    ...(filters.has_follow_up !== undefined ? { has_follow_up: filters.has_follow_up } : {}),
    ...(filters.include_archived ? { include_archived: filters.include_archived } : {}),
    ...(filters.sort ? { sort: filters.sort } : {}),
  };
  return useQuery({
    queryKey: applicationKeys.list(query),
    queryFn: async (): Promise<PageApplicationSummary> => {
      const res = await api.GET("/api/v1/applications", { params: { query } });
      return unwrapOrThrow(res);
    },
    placeholderData: (prev) => prev,
  });
}

export function useApplicationDetailQuery(applicationId: string | undefined) {
  return useQuery({
    queryKey: applicationKeys.detail(applicationId ?? ""),
    enabled: Boolean(applicationId),
    queryFn: async (): Promise<ApplicationDetail> => {
      const res = await api.GET("/api/v1/applications/{application_id}", {
        params: { path: { application_id: applicationId! } },
      });
      return unwrapOrThrow(res);
    },
  });
}

export function useApplicationPromptQuery(applicationId: string | undefined) {
  return useQuery({
    queryKey: applicationKeys.prompt(applicationId ?? ""),
    enabled: Boolean(applicationId),
    queryFn: async (): Promise<RenderedPrompt> => {
      const res = await api.GET("/api/v1/applications/{application_id}/prompt", {
        params: { path: { application_id: applicationId! } },
      });
      return unwrapOrThrow(res);
    },
  });
}

export function useExtractJobUrlMutation() {
  return useMutation({
    mutationFn: async (url: string): Promise<ExtractJobUrlResponse> => {
      const res = await api.POST("/api/v1/applications/extract-url", {
        body: { url },
      });
      return unwrapOrThrow(res);
    },
  });
}

export function useStartApplicationFromJobMutation() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (jobId: string): Promise<StartFromJobResponse> => {
      const res = await api.POST("/api/v1/applications/from-job/{job_id}", {
        params: { path: { job_id: jobId } },
      });
      return unwrapOrThrow(res);
    },
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: applicationKeys.all });
      void qc.invalidateQueries({ queryKey: jobKeys.all });
    },
  });
}

export function useCreateManualApplicationMutation() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (body: CreateManualApplicationRequest): Promise<ApplicationDetail> => {
      const res = await api.POST("/api/v1/applications", { body });
      return unwrapOrThrow(res);
    },
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: applicationKeys.all });
    },
  });
}

export function useUpdateApplicationMutation() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (vars: {
      applicationId: string;
      body: UpdateApplicationRequest;
    }): Promise<ApplicationDetail> => {
      const res = await api.PATCH("/api/v1/applications/{application_id}", {
        params: { path: { application_id: vars.applicationId } },
        body: vars.body,
      });
      return unwrapOrThrow(res);
    },
    onSuccess: (updated) => {
      qc.setQueryData(applicationKeys.detail(updated.id), updated);
      void qc.invalidateQueries({ queryKey: applicationKeys.all });
      void qc.invalidateQueries({ queryKey: jobKeys.all });
    },
  });
}

export function useDeleteApplicationMutation() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (applicationId: string): Promise<void> => {
      const res = await api.DELETE("/api/v1/applications/{application_id}", {
        params: { path: { application_id: applicationId } },
      });
      if (res.error !== undefined || !res.response.ok) {
        unwrapOrThrow(res);
      }
    },
    onSuccess: (_data, applicationId) => {
      qc.removeQueries({ queryKey: applicationKeys.detail(applicationId) });
      void qc.invalidateQueries({ queryKey: applicationKeys.all });
      void qc.invalidateQueries({ queryKey: jobKeys.all });
    },
  });
}

export function useSaveDocumentYamlMutation() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (vars: {
      applicationId: string;
      docType: DocumentType;
      yamlContent: string;
    }): Promise<ApplicationDocument> => {
      const res = await api.PUT("/api/v1/applications/{application_id}/documents/{doc_type}", {
        params: {
          path: { application_id: vars.applicationId, doc_type: vars.docType },
        },
        body: { yaml_content: vars.yamlContent },
      });
      return unwrapOrThrow(res);
    },
    onSuccess: (_doc, vars) => {
      void qc.invalidateQueries({ queryKey: applicationKeys.detail(vars.applicationId) });
      void qc.invalidateQueries({ queryKey: applicationKeys.all });
    },
  });
}

export function useGenerateDocumentPdfMutation() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (vars: {
      applicationId: string;
      docType: DocumentType;
      yamlContent?: string;
      saveYaml?: boolean;
    }): Promise<{ blob: Blob; filename: string }> => {
      const res = await api.POST(
        "/api/v1/applications/{application_id}/documents/{doc_type}/pdf",
        {
          params: {
            path: { application_id: vars.applicationId, doc_type: vars.docType },
          },
          body: vars.yamlContent
            ? { yaml_content: vars.yamlContent, save_yaml: vars.saveYaml ?? true }
            : undefined,
          parseAs: "blob",
        },
      );
      if (res.error !== undefined || !res.response.ok || !(res.data instanceof Blob)) {
        throw new ApiRequestError(toUiError(res.error, res.response));
      }
      const fallback = vars.docType === "cv" ? "CV.pdf" : "Cover_Letter.pdf";
      const filename = extractFilenameFromResponse(res.response, fallback);
      return { blob: res.data, filename };
    },
    onSuccess: (_result, vars) => {
      void qc.invalidateQueries({ queryKey: applicationKeys.detail(vars.applicationId) });
      void qc.invalidateQueries({ queryKey: applicationKeys.all });
    },
  });
}

export function useCreateInterviewMutation() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (vars: {
      applicationId: string;
      body: CreateInterviewRequest;
    }): Promise<ApplicationInterview> => {
      const res = await api.POST("/api/v1/applications/{application_id}/interviews", {
        params: { path: { application_id: vars.applicationId } },
        body: vars.body,
      });
      return unwrapOrThrow(res);
    },
    onSuccess: (_data, vars) => {
      void qc.invalidateQueries({ queryKey: applicationKeys.detail(vars.applicationId) });
      void qc.invalidateQueries({ queryKey: applicationKeys.all });
    },
  });
}

export function useUpdateInterviewMutation() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (vars: {
      applicationId: string;
      interviewId: string;
      body: UpdateInterviewRequest;
    }): Promise<ApplicationInterview> => {
      const res = await api.PATCH(
        "/api/v1/applications/{application_id}/interviews/{interview_id}",
        {
          params: {
            path: { application_id: vars.applicationId, interview_id: vars.interviewId },
          },
          body: vars.body,
        },
      );
      return unwrapOrThrow(res);
    },
    onSuccess: (_data, vars) => {
      void qc.invalidateQueries({ queryKey: applicationKeys.detail(vars.applicationId) });
      void qc.invalidateQueries({ queryKey: applicationKeys.all });
    },
  });
}

export function useDeleteInterviewMutation() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (vars: { applicationId: string; interviewId: string }): Promise<void> => {
      const res = await api.DELETE(
        "/api/v1/applications/{application_id}/interviews/{interview_id}",
        {
          params: {
            path: { application_id: vars.applicationId, interview_id: vars.interviewId },
          },
        },
      );
      if (res.error !== undefined || !res.response.ok) {
        unwrapOrThrow(res);
      }
    },
    onSuccess: (_data, vars) => {
      void qc.invalidateQueries({ queryKey: applicationKeys.detail(vars.applicationId) });
      void qc.invalidateQueries({ queryKey: applicationKeys.all });
    },
  });
}

export function useAddNoteMutation() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (vars: {
      applicationId: string;
      message: string;
    }): Promise<ApplicationEvent> => {
      const res = await api.POST("/api/v1/applications/{application_id}/notes", {
        params: { path: { application_id: vars.applicationId } },
        body: { message: vars.message },
      });
      return unwrapOrThrow(res);
    },
    onSuccess: (_data, vars) => {
      void qc.invalidateQueries({ queryKey: applicationKeys.detail(vars.applicationId) });
    },
  });
}
