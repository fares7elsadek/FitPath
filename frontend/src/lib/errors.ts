export interface UiError {
  status: number;
  message: string;
  fieldErrors?: Record<string, string>;
  requestId?: string;
  retryAfterSeconds?: number;
}

export class ApiRequestError extends Error {
  readonly uiError: UiError;

  constructor(uiError: UiError) {
    super(uiError.message);
    this.name = "ApiRequestError";
    this.uiError = uiError;
  }
}

interface ValidationDetailItem {
  loc?: Array<string | number>;
  msg?: string;
}

export function parseRetryAfterHeader(value: string | null): number | undefined {
  if (!value) return undefined;
  const trimmed = value.trim();
  if (/^\d+$/.test(trimmed)) {
    return Number.parseInt(trimmed, 10);
  }
  const dateMs = Date.parse(trimmed);
  if (!Number.isNaN(dateMs)) {
    return Math.max(1, Math.ceil((dateMs - Date.now()) / 1000));
  }
  return undefined;
}

export function toUiError(
  errorBody: unknown,
  response?: Response,
  fallbackMessage = "Something went wrong. Please try again.",
): UiError {
  const status = response?.status ?? 0;
  const retryAfterSeconds = parseRetryAfterHeader(response?.headers.get("retry-after") ?? null);
  const headerRequestId = response?.headers.get("x-request-id") ?? undefined;

  if (errorBody instanceof ApiRequestError) {
    return errorBody.uiError;
  }

  if (errorBody && typeof errorBody === "object") {
    const record = errorBody as Record<string, unknown>;
    const requestId =
      typeof record.request_id === "string" ? record.request_id : headerRequestId;

    // FitPath AppException format: { error: "...", request_id?: "..." }
    if (typeof record.error === "string" && record.error.trim().length > 0) {
      return {
        status,
        message: record.error,
        requestId,
        retryAfterSeconds,
      };
    }

    // FastAPI 422 validation format: { detail: [{ loc: ["body", "field"], msg: "..." }] }
    if (Array.isArray(record.detail)) {
      const fieldErrors: Record<string, string> = {};
      const messages: string[] = [];

      for (const item of record.detail as ValidationDetailItem[]) {
        const msg = typeof item.msg === "string" ? item.msg : "Invalid value";
        const loc = Array.isArray(item.loc) ? item.loc : [];
        const field = loc.length > 0 ? String(loc[loc.length - 1]) : undefined;
        if (field && field !== "body" && field !== "query") {
          fieldErrors[field] = msg;
        }
        messages.push(field ? `${field}: ${msg}` : msg);
      }

      return {
        status,
        message: messages[0] ?? "Please check the highlighted fields.",
        fieldErrors: Object.keys(fieldErrors).length > 0 ? fieldErrors : undefined,
        requestId,
        retryAfterSeconds,
      };
    }

    if (typeof record.detail === "string" && record.detail.trim().length > 0) {
      return {
        status,
        message: record.detail,
        requestId,
        retryAfterSeconds,
      };
    }
  }

  if (errorBody instanceof Error && errorBody.message) {
    return {
      status,
      message: errorBody.message,
      requestId: headerRequestId,
      retryAfterSeconds,
    };
  }

  return {
    status,
    message: fallbackMessage,
    requestId: headerRequestId,
    retryAfterSeconds,
  };
}
