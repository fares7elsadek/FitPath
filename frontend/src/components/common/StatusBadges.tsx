import {
  AlertTriangle,
  CheckCircle2,
  Clock,
  Loader2,
  PauseCircle,
  Slash,
  XCircle,
} from "lucide-react";

import type { ProviderKind, ScanStatus } from "@/api/types";
import { Badge } from "@/components/ui/badge";
import { getProviderLabel } from "@/lib/providers";
import { getSourceHealth, type SourceHealthInput } from "@/lib/source-health";

export function SourceHealthBadge({ source }: { source: SourceHealthInput }) {
  const health = getSourceHealth(source);

  switch (health.kind) {
    case "healthy":
      return (
        <Badge variant="success">
          <CheckCircle2 className="h-3.5 w-3.5" strokeWidth={1.5} />
          {health.label}
        </Badge>
      );
    case "pending":
      return (
        <Badge variant="info">
          <Clock className="h-3.5 w-3.5" strokeWidth={1.5} />
          {health.label}
        </Badge>
      );
    case "degraded":
      return (
        <Badge variant="warning">
          <AlertTriangle className="h-3.5 w-3.5" strokeWidth={1.5} />
          {health.label}
        </Badge>
      );
    case "paused":
      return (
        <Badge variant="danger">
          <PauseCircle className="h-3.5 w-3.5" strokeWidth={1.5} />
          {health.label}
        </Badge>
      );
    case "disabled":
      return (
        <Badge variant="muted">
          <Slash className="h-3.5 w-3.5" strokeWidth={1.5} />
          {health.label}
        </Badge>
      );
  }
}

export function ScanStatusBadge({ status }: { status: ScanStatus }) {
  switch (status) {
    case "succeeded":
      return (
        <Badge variant="success">
          <CheckCircle2 className="h-3.5 w-3.5" strokeWidth={1.5} />
          Succeeded
        </Badge>
      );
    case "running":
      return (
        <Badge variant="info">
          <Loader2 className="h-3.5 w-3.5 animate-spin" strokeWidth={1.5} />
          Running
        </Badge>
      );
    case "anomalous":
      return (
        <Badge variant="warning">
          <AlertTriangle className="h-3.5 w-3.5" strokeWidth={1.5} />
          Anomalous
        </Badge>
      );
    case "failed":
      return (
        <Badge variant="danger">
          <XCircle className="h-3.5 w-3.5" strokeWidth={1.5} />
          Failed
        </Badge>
      );
  }
}

export function ProviderBadge({ kind }: { kind: ProviderKind }) {
  return <Badge variant="outline">{getProviderLabel(kind)}</Badge>;
}
