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

const TONE_DOT: Record<StatTone, string | null> = {
  default: null,
  primary: "bg-brand",
  agent: "bg-agent",
  success: "bg-status-success",
  info: "bg-status-info",
  warning: "bg-status-warning",
  danger: "bg-status-danger",
  muted: null,
};

interface StatCardProps {
  label: string;
  value: number | string | null;
  hint?: string;
  /** Kept in props for API compatibility; stat cards stay focused on numbers per design system. */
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
  tone = "default",
  to,
  action,
  compact = false,
  className,
}: StatCardProps) {
  const dotClass = TONE_DOT[tone];
  const inner = (
    <div
      className={cn(
        "flex h-full flex-col justify-between rounded-xl border border-border bg-card text-card-foreground",
        compact ? "p-4" : "p-5",
        to && "fp-surface-interactive",
        className,
      )}
    >
      <div className="flex items-center justify-between gap-2">
        <span className="inline-flex items-center gap-2 text-[13px] font-normal text-muted-foreground">
          {dotClass ? (
            <span aria-hidden="true" className={cn("h-1.5 w-1.5 shrink-0 rounded-full", dotClass)} />
          ) : null}
          <span className="truncate">{label}</span>
        </span>
        {action ?? null}
      </div>

      <div className={cn(compact ? "mt-2" : "mt-3")}>
        {value === null ? (
          <Skeleton className="h-7 w-16" />
        ) : (
          <div
            className={cn(
              "font-medium leading-none tabular-nums",
              compact ? "text-xl sm:text-2xl" : "text-2xl sm:text-[30px]",
              tone === "muted" ? "text-muted-foreground" : "text-foreground",
            )}
          >
            {value}
          </div>
        )}
        {hint ? <p className="mt-2 truncate text-xs text-muted-foreground">{hint}</p> : null}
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
