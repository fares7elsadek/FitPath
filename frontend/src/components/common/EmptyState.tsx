import type { ReactNode } from "react";

import { FitPathMark } from "@/components/brand/FitPathLogo";
import { cn } from "@/lib/utils";

interface EmptyStateProps {
  icon?: ReactNode;
  title: string;
  description: string;
  action?: ReactNode;
  className?: string;
}

export function EmptyState({ icon, title, description, action, className }: EmptyStateProps) {
  return (
    <div
      className={cn(
        "fp-dot-grid relative flex flex-col items-center justify-center overflow-hidden rounded-[14px] border border-border bg-surface-subtle/60 px-6 py-11 sm:py-14 text-center",
        className,
      )}
    >
      <div className="mb-3.5 flex h-11 w-11 items-center justify-center rounded-[12px] border border-border bg-card text-foreground-secondary">
        {icon ?? <FitPathMark size="sm" />}
      </div>
      <h3 className="text-base font-semibold tracking-[-0.015em] text-foreground">{title}</h3>
      <p className="mt-1.5 max-w-md text-[13px] leading-5 text-muted-foreground">{description}</p>
      {action ? (
        <div className="mt-5 flex flex-wrap items-center justify-center gap-2">{action}</div>
      ) : null}
    </div>
  );
}
