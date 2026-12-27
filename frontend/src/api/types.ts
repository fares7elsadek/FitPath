import type { components } from "../../openapi/schema";

export type CurrentUser = components["schemas"]["CurrentUserResponse"];
export type LoginRequest = components["schemas"]["LoginRequest"];
export type LoginSuccessResponse = components["schemas"]["LoginSuccessResponse"];
export type RefreshTokenSuccessResponse = components["schemas"]["RefreshTokenSuccessResponse"];

export type Company = components["schemas"]["CompanyResponse"];
export type CompanyAlias = components["schemas"]["CompanyAliasResponse"];
export type CreateCompanyRequest = components["schemas"]["CreateCompanyRequest"];
export type UpdateCompanyRequest = components["schemas"]["UpdateCompanyRequest"];
export type PageCompany = components["schemas"]["Page_CompanyResponse_"];

export type ProviderKind = components["schemas"]["ProviderKind"];
export type ProviderConfigField = components["schemas"]["ProviderConfigFieldResponse"];
export type SupportedProvider = components["schemas"]["SupportedProviderResponse"];
export type SupportedProvidersResponse = components["schemas"]["SupportedProvidersResponse"];
export type ScanStatus = components["schemas"]["ScanStatus"];
export type JobSource = components["schemas"]["JobSourceResponse"];
export type ScanRun = components["schemas"]["ScanRunResponse"];
export type DetectedSource = components["schemas"]["DetectedSourceResponse"];
export type CreateSourceRequest = components["schemas"]["CreateSourceRequest"];
export type UpdateSourceRequest = components["schemas"]["UpdateSourceRequest"];
export type TriggerScanResponse = components["schemas"]["TriggerScanResponse"];
export type BulkCreateSourcesRequest = components["schemas"]["BulkCreateSourcesRequest"];
export type BulkCreateSourcesResponse = components["schemas"]["BulkCreateSourcesResponse"];
export type BulkCreateSourceItemResult = components["schemas"]["BulkCreateSourceItemResult"];
export type BulkUpdateScheduleRequest = components["schemas"]["BulkUpdateScheduleRequest"];
export type BulkUpdateScheduleResponse = components["schemas"]["BulkUpdateScheduleResponse"];
export type PageJobSource = components["schemas"]["Page_JobSourceResponse_"];
export type PageScanRun = components["schemas"]["Page_ScanRunResponse_"];

export type FilterDecision = components["schemas"]["FilterDecision"];
export type JobStatus = components["schemas"]["JobStatus"];
export type RuleResult = components["schemas"]["RuleResultResponse"];
export type JobAIEvaluation = components["schemas"]["JobAIEvaluationResponse"];
export type AIStatus = components["schemas"]["AIStatusResponse"];
export type JobSummary = components["schemas"]["JobSummaryResponse"];
export type LinkedPosting = components["schemas"]["LinkedPostingResponse"];
export type JobDetail = components["schemas"]["JobDetailResponse"];
export type JobStats = components["schemas"]["JobStatsResponse"];
export type PageJobSummary = components["schemas"]["Page_JobSummaryResponse_"];
export type OverrideResponse = components["schemas"]["OverrideResponse"];
export type BulkOverrideResponse = components["schemas"]["BulkOverrideResponse"];
export type DeleteRejectedJobsResponse = components["schemas"]["DeleteRejectedJobsResponse"];
export type UnmergeResponse = components["schemas"]["UnmergeResponse"];

export type UnknownVisaPolicy = components["schemas"]["UnknownVisaPolicy"];
export type FilterProfilePayload = components["schemas"]["FilterProfilePayload"];
export type FilterProfile = components["schemas"]["FilterProfileResponse"];
export type FilterOptions = components["schemas"]["FilterOptionsResponse"];
export type FilterPreview = components["schemas"]["FilterPreviewResponse"];
export type ReevaluateResponse = components["schemas"]["ReevaluateResponse"];

export type ApplicationStatus = components["schemas"]["ApplicationStatus"];
export type DocumentType = components["schemas"]["DocumentType"];
export type InterviewKind = components["schemas"]["InterviewKind"];
export type InterviewOutcome = components["schemas"]["InterviewOutcome"];
export type ApplicationEventType = components["schemas"]["ApplicationEventType"];
export type ApplicationSettings = components["schemas"]["ApplicationSettingsResponse"];
export type ApplicationSettingsPayload = components["schemas"]["ApplicationSettingsPayload"];
export type ApplicationSummary = components["schemas"]["ApplicationSummaryResponse"];
export type ApplicationBoard = components["schemas"]["ApplicationBoardResponse"];
export type ApplicationDocument = components["schemas"]["ApplicationDocumentResponse"];
export type ApplicationInterview = components["schemas"]["ApplicationInterviewResponse"];
export type ApplicationEvent = components["schemas"]["ApplicationEventResponse"];
export type ApplicationDetail = components["schemas"]["ApplicationDetailResponse"];
export type PageApplicationSummary = components["schemas"]["Page_ApplicationSummaryResponse_"];
export type StartFromJobResponse = components["schemas"]["StartFromJobResponse"];
export type RenderedPrompt = components["schemas"]["RenderedPromptResponse"];
export type CreateManualApplicationRequest =
  components["schemas"]["CreateManualApplicationRequest"];
export type UpdateApplicationRequest = components["schemas"]["UpdateApplicationRequest"];
export type CreateInterviewRequest = components["schemas"]["CreateInterviewRequest"];
export type UpdateInterviewRequest = components["schemas"]["UpdateInterviewRequest"];
export type ExtractJobUrlResponse = components["schemas"]["ExtractJobUrlResponse"];
