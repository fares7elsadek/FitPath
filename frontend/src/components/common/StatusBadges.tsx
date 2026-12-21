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
import { getSourceHealth, type SourceHealthInput } from "@/lib/source-health";

export function SourceHealthBadge({ source }: { source: SourceHealthInput }) {
  const health = getSourceHealth(source);

  switch (health.kind) {
    case "healthy":
      return (
        <Badge variant="success">
          <CheckCircle2 className="h-3 w-3" />
          {health.label}
        </Badge>
      );
    case "pending":
      return (
        <Badge variant="info">
          <Clock className="h-3 w-3" />
          {health.label}
        </Badge>
      );
    case "degraded":
      return (
        <Badge variant="warning">
          <AlertTriangle className="h-3 w-3" />
          {health.label}
        </Badge>
      );
    case "paused":
      return (
        <Badge variant="danger">
          <PauseCircle className="h-3 w-3" />
          {health.label}
        </Badge>
      );
    case "disabled":
      return (
        <Badge variant="muted">
          <Slash className="h-3 w-3" />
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
          <CheckCircle2 className="h-3 w-3" />
          Succeeded
        </Badge>
      );
    case "running":
      return (
        <Badge variant="info">
          <Loader2 className="h-3 w-3 animate-spin" />
          Running
        </Badge>
      );
    case "anomalous":
      return (
        <Badge variant="warning">
          <AlertTriangle className="h-3 w-3" />
          Anomalous
        </Badge>
      );
    case "failed":
      return (
        <Badge variant="danger">
          <XCircle className="h-3 w-3" />
          Failed
        </Badge>
      );
  }
}

const PROVIDER_LABELS: Record<ProviderKind, string> = {
  greenhouse: "Greenhouse",
  lever: "Lever",
  ashby: "Ashby",
  manual: "Manual",
};

export function ProviderBadge({ kind }: { kind: ProviderKind }) {
  return <Badge variant="outline">{PROVIDER_LABELS[kind] ?? kind}</Badge>;
}
