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
export type ScanStatus = components["schemas"]["ScanStatus"];
export type JobSource = components["schemas"]["JobSourceResponse"];
export type ScanRun = components["schemas"]["ScanRunResponse"];
export type DetectedSource = components["schemas"]["DetectedSourceResponse"];
export type CreateSourceRequest = components["schemas"]["CreateSourceRequest"];
export type UpdateSourceRequest = components["schemas"]["UpdateSourceRequest"];
export type TriggerScanResponse = components["schemas"]["TriggerScanResponse"];
export type PageJobSource = components["schemas"]["Page_JobSourceResponse_"];
export type PageScanRun = components["schemas"]["Page_ScanRunResponse_"];

export type FilterDecision = components["schemas"]["FilterDecision"];
export type JobStatus = components["schemas"]["JobStatus"];
export type RuleResult = components["schemas"]["RuleResultResponse"];
export type JobSummary = components["schemas"]["JobSummaryResponse"];
export type LinkedPosting = components["schemas"]["LinkedPostingResponse"];
export type JobDetail = components["schemas"]["JobDetailResponse"];
export type JobStats = components["schemas"]["JobStatsResponse"];
export type PageJobSummary = components["schemas"]["Page_JobSummaryResponse_"];
export type OverrideResponse = components["schemas"]["OverrideResponse"];
export type UnmergeResponse = components["schemas"]["UnmergeResponse"];

export type UnknownVisaPolicy = components["schemas"]["UnknownVisaPolicy"];
export type FilterProfilePayload = components["schemas"]["FilterProfilePayload"];
export type FilterProfile = components["schemas"]["FilterProfileResponse"];
export type FilterOptions = components["schemas"]["FilterOptionsResponse"];
export type FilterPreview = components["schemas"]["FilterPreviewResponse"];
export type ReevaluateResponse = components["schemas"]["ReevaluateResponse"];
