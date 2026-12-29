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
  icon,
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
              compact ? "p-3.5 sm:p-4" : "p-3.5 sm:p-4",
              to && "hover:bg-surface-elevated",
            )
          : cn(
              "rounded-[14px] border border-border bg-card",
              compact ? "p-3.5 sm:p-4" : "p-4",
              to && "fp-surface-interactive",
            ),
        !to && className,
      )}
    >
      <div className="flex items-center justify-between gap-2">
        <span className="inline-flex min-w-0 items-center gap-2 text-xs font-medium text-foreground-secondary">
          {icon ? (
            <span className="text-muted-foreground">{icon}</span>
          ) : dotClass ? (
            <span aria-hidden="true" className={cn("h-2 w-2 shrink-0 rounded-full", dotClass)} />
          ) : null}
          <span className="truncate">{label}</span>
        </span>
        {action ? (
          action
        ) : to ? (
          <ArrowUpRight
            strokeWidth={1.5}
            className="h-3.5 w-3.5 shrink-0 text-muted-foreground transition-[color,transform] duration-150 group-hover:translate-x-0.5 group-hover:-translate-y-0.5 group-hover:text-foreground"
          />
        ) : null}
      </div>

      <div className={cn(compact ? "mt-2" : "mt-2.5")}>
        {value === null ? (
          <Skeleton className="h-7 w-14" />
        ) : (
          <div
            className={cn(
              "font-mono font-semibold leading-none tracking-[-0.03em] tabular-nums",
              compact ? "text-xl sm:text-2xl" : "text-2xl sm:text-[28px]",
              tone === "muted" ? "text-muted-foreground" : "text-foreground",
            )}
          >
            {typeof value === "number" ? value.toLocaleString() : value}
          </div>
        )}
        {hint ? (
          <p className="mt-1.5 line-clamp-2 text-xs leading-4 text-muted-foreground">{hint}</p>
        ) : null}
      </div>
    </div>
  );

  if (to) {
    return (
      <Link
        to={to}
        className={cn(
          "block h-full focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
          !isLedger && "rounded-[14px]",
          className,
        )}
      >
        {inner}
      </Link>
    );
  }

  return inner;
}
