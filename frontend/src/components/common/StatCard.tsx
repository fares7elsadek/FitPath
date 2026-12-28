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
  primary: "text-foreground",
  agent: "text-agent",
  success: "text-status-success",
  info: "text-foreground",
  warning: "text-status-warning",
  danger: "text-status-danger",
  muted: "text-muted-foreground",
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
        <span className="text-[13px] font-normal text-muted-foreground">{label}</span>
        {action ?? null}
      </div>

      <div className={cn(compact ? "mt-2" : "mt-3")}>
        {value === null ? (
          <Skeleton className="h-7 w-16" />
        ) : (
          <div
            className={cn(
              "font-medium leading-none tabular-nums",
              compact ? "text-xl sm:text-2xl" : "text-2xl sm:text-[28px]",
              TONE_VALUE[tone],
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
