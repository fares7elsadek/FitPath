import { AlertTriangle, Loader2, PauseCircle, XCircle } from "lucide-react";

import type { ProviderKind, ScanStatus } from "@/api/types";
import { Badge } from "@/components/ui/badge";
import { getProviderLabel } from "@/lib/providers";
import { getSourceHealth, type SourceHealthInput } from "@/lib/source-health";

export function SourceHealthBadge({ source }: { source: SourceHealthInput }) {
  const health = getSourceHealth(source);

  switch (health.kind) {
    case "healthy":
      return (
        <Badge variant="outline" className="text-foreground-secondary">
          <span aria-hidden="true" className="h-1.5 w-1.5 rounded-full bg-status-success" />
          {health.label}
        </Badge>
      );
    case "pending":
      return (
        <Badge variant="outline" className="text-foreground-secondary">
          <span aria-hidden="true" className="h-1.5 w-1.5 rounded-full bg-status-info" />
          {health.label}
        </Badge>
      );
    case "degraded":
      return (
        <Badge variant="warning">
          <AlertTriangle className="h-3 w-3" strokeWidth={1.5} />
          {health.label}
        </Badge>
      );
    case "paused":
      return (
        <Badge variant="danger">
          <PauseCircle className="h-3 w-3" strokeWidth={1.5} />
          {health.label}
        </Badge>
      );
    case "disabled":
      return (
        <Badge variant="muted">
          <span aria-hidden="true" className="h-1.5 w-1.5 rounded-full bg-muted-foreground/60" />
          {health.label}
        </Badge>
      );
  }
}

export function ScanStatusBadge({ status }: { status: ScanStatus }) {
  switch (status) {
    case "succeeded":
      return (
        <Badge variant="outline" className="text-foreground-secondary">
          <span aria-hidden="true" className="h-1.5 w-1.5 rounded-full bg-status-success" />
          Succeeded
        </Badge>
      );
    case "running":
      return (
        <Badge variant="info">
          <Loader2 className="h-3 w-3 animate-spin" strokeWidth={1.5} />
          Running
        </Badge>
      );
    case "anomalous":
      return (
        <Badge variant="warning">
          <AlertTriangle className="h-3 w-3" strokeWidth={1.5} />
          Anomalous
        </Badge>
      );
    case "failed":
      return (
        <Badge variant="danger">
          <XCircle className="h-3 w-3" strokeWidth={1.5} />
          Failed
        </Badge>
      );
  }
}

export function ProviderBadge({ kind }: { kind: ProviderKind }) {
  return <Badge variant="outline">{getProviderLabel(kind)}</Badge>;
}
