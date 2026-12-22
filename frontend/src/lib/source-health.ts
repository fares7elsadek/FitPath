export type SourceHealthKind = "healthy" | "pending" | "degraded" | "paused" | "disabled";

export interface SourceHealth {
  kind: SourceHealthKind;
  label: string;
}

export interface SourceHealthInput {
  enabled: boolean;
  consecutive_failures: number;
  last_success_at: string | null;
  last_error: string | null;
}

export function getSourceHealth(source: SourceHealthInput): SourceHealth {
  if (!source.enabled) {
    if (source.last_error) {
      return { kind: "paused", label: "Auto-paused" };
    }
    return { kind: "disabled", label: "Disabled" };
  }

  if (source.consecutive_failures > 0) {
    return { kind: "degraded", label: `Degraded (${source.consecutive_failures})` };
  }

  if (!source.last_success_at) {
    return { kind: "pending", label: "Pending" };
  }

  return { kind: "healthy", label: "Healthy" };
}
