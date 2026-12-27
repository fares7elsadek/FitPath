import type { ReactNode } from "react";
import { Link } from "react-router-dom";

import { Skeleton } from "@/components/ui/skeleton";
import { cn } from "@/lib/utils";

export type StatTone =
  | "default"
  | "primary"
  | "agent"
  | "success"
  | "info"
  | "warning"
  | "danger"
  | "muted";

const TONE_VALUE: Record<StatTone, string> = {
  default: "text-foreground",
  primary: "text-primary",
  agent: "text-agent",
  success: "text-status-success",
  info: "text-status-info",
  warning: "text-status-warning",
  danger: "text-status-danger",
  muted: "text-muted-foreground",
};

const TONE_ICON_BG: Record<StatTone, string> = {
  default: "bg-surface-subtle text-muted-foreground border-border/70",
  primary: "bg-primary/14 text-primary border-primary/25",
  agent: "bg-agent-bg text-agent border-agent-border/80",
  success: "bg-status-success-bg text-status-success border-status-success-border/70",
  info: "bg-status-info-bg text-status-info border-status-info-border/70",
  warning: "bg-status-warning-bg text-status-warning border-status-warning-border/70",
  danger: "bg-status-danger-bg text-status-danger border-status-danger-border/70",
  muted: "bg-muted text-muted-foreground border-border/70",
};

interface StatCardProps {
  label: string;
  value: number | string | null;
  hint?: string;
  icon?: ReactNode;
  tone?: StatTone;
  to?: string;
  action?: ReactNode;
  compact?: boolean;
  className?: string;
}

export function StatCard({
  label,
  value,
  hint,
  icon,
  tone = "default",
  to,
  action,
  compact = false,
  className,
}: StatCardProps) {
  const inner = (
    <div
      className={cn(
        "flex h-full flex-col justify-between rounded-2xl border border-border/85 bg-card text-card-foreground shadow-xs",
        compact ? "p-3.5 sm:p-4" : "p-4 sm:p-5",
        to && "fp-surface-interactive hover:bg-surface-elevated",
        className,
      )}
    >
      <div className="flex items-start justify-between gap-2">
        <span className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
          {label}
        </span>
        {action ? (
          action
        ) : icon ? (
          <span
            className={cn(
              "flex h-8 w-8 shrink-0 items-center justify-center rounded-xl border",
              TONE_ICON_BG[tone],
            )}
          >
            {icon}
          </span>
        ) : null}
      </div>

      <div className={cn(compact ? "mt-2" : "mt-3")}>
        {value === null ? (
          <Skeleton className="h-7 w-16" />
        ) : (
          <div
            className={cn(
              "font-display font-extrabold tracking-tight tabular-nums",
              compact ? "text-xl sm:text-2xl" : "text-2xl sm:text-3xl",
              TONE_VALUE[tone],
            )}
          >
            {value}
          </div>
        )}
        {hint ? <p className="mt-1 truncate text-xs text-muted-foreground">{hint}</p> : null}
      </div>
    </div>
  );

  if (to) {
    return (
      <Link
        to={to}
        className="block rounded-2xl focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background"
      >
        {inner}
      </Link>
    );
  }

  return inner;
}
