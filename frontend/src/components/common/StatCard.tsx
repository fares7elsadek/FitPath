import type { ReactNode } from "react";
import { Link } from "react-router-dom";

import { Skeleton } from "@/components/ui/skeleton";
import { cn } from "@/lib/utils";

export type StatTone = "default" | "primary" | "success" | "info" | "warning" | "danger" | "muted";

const TONE_VALUE: Record<StatTone, string> = {
  default: "text-foreground",
  primary: "text-primary",
  success: "text-status-success",
  info: "text-status-info",
  warning: "text-status-warning",
  danger: "text-status-danger",
  muted: "text-muted-foreground",
};

const TONE_ICON_BG: Record<StatTone, string> = {
  default: "bg-surface-subtle text-muted-foreground",
  primary: "bg-primary/12 text-primary",
  success: "bg-status-success-bg text-status-success",
  info: "bg-status-info-bg text-status-info",
  warning: "bg-status-warning-bg text-status-warning",
  danger: "bg-status-danger-bg text-status-danger",
  muted: "bg-muted text-muted-foreground",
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
        "flex h-full flex-col justify-between rounded-xl border border-border/85 bg-card text-card-foreground shadow-2xs transition-colors",
        compact ? "p-3.5 sm:p-4" : "p-4 sm:p-5",
        to && "hover:border-primary/40 hover:bg-accent/25",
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
              "flex h-7 w-7 shrink-0 items-center justify-center rounded-lg",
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
              "font-display font-bold tracking-tight tabular-nums",
              compact ? "text-xl sm:text-2xl" : "text-2xl sm:text-3xl",
              TONE_VALUE[tone],
            )}
          >
            {value}
          </div>
        )}
        {hint ? (
          <p className="mt-1 truncate text-xs text-muted-foreground">{hint}</p>
        ) : null}
      </div>
    </div>
  );

  if (to) {
    return (
      <Link
        to={to}
        className="block rounded-xl focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background"
      >
        {inner}
      </Link>
    );
  }

  return inner;
}
