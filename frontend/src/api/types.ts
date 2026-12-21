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
