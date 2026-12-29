import { ArrowUpRight } from "lucide-react";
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
  icon?: ReactNode;
  tone?: StatTone;
  to?: string;
  action?: ReactNode;
  compact?: boolean;
  variant?: "card" | "ledger";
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
  variant = "card",
  className,
}: StatCardProps) {
  const dotClass = TONE_DOT[tone];
  const isLedger = variant === "ledger";

  const inner = (
    <div
      className={cn(
        "group flex h-full flex-col justify-between text-card-foreground",
        isLedger
          ? cn(
              "bg-card transition-colors duration-150",
              compact ? "p-3.5 sm:p-4" : "p-3.5 sm:p-5",
              to && "hover:bg-surface-subtle/65",
            )
          : cn(
              "rounded-[14px] border border-border bg-card shadow-[0_1px_3px_rgba(22,24,23,0.035)] dark:shadow-none",
              compact ? "p-3.5 sm:p-4" : "p-4 sm:p-5",
              to && "fp-surface-interactive",
            ),
        className,
      )}
    >
      <div className="flex items-start justify-between gap-2">
        <span className="inline-flex min-w-0 items-center gap-1.5 text-xs sm:text-[13px] font-normal leading-4 text-muted-foreground">
          {dotClass ? (
            <span aria-hidden="true" className={cn("h-2 w-2 shrink-0 rounded-full", dotClass)} />
          ) : null}
          <span className="line-clamp-1">{label}</span>
        </span>
        {action ? (
          action
        ) : to ? (
          <ArrowUpRight
            strokeWidth={1.5}
            className="h-3.5 w-3.5 shrink-0 text-muted-foreground/60 transition-[color,transform] duration-150 group-hover:translate-x-0.5 group-hover:-translate-y-0.5 group-hover:text-brand"
          />
        ) : null}
      </div>

      <div className={cn(compact ? "mt-2.5" : "mt-3 sm:mt-3.5")}>
        {value === null ? (
          <Skeleton className="h-8 w-16" />
        ) : (
          <div
            className={cn(
              "font-mono font-medium leading-none tracking-[-0.03em] tabular-nums",
              compact ? "text-xl sm:text-2xl" : "text-2xl sm:text-[32px]",
              tone === "muted" ? "text-muted-foreground" : "text-foreground",
            )}
          >
            {value}
          </div>
        )}
        {hint ? (
          <p className="mt-2 line-clamp-2 text-xs leading-4 text-muted-foreground">{hint}</p>
        ) : null}
      </div>
    </div>
  );

  if (to) {
    return (
      <Link
        to={to}
        className={cn(
          "block h-full focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset",
          !isLedger && "rounded-[14px]",
        )}
      >
        {inner}
      </Link>
    );
  }

  return inner;
}
