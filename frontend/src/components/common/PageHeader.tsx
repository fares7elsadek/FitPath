import { ArrowLeft } from "lucide-react";
import type { ReactNode } from "react";
import { Link } from "react-router-dom";

import { cn } from "@/lib/utils";

interface PageHeaderProps {
  title: string;
  description?: string;
  eyebrow?: string;
  actions?: ReactNode;
  backTo?: string;
  backLabel?: string;
  trailingBreadcrumb?: ReactNode;
  leading?: ReactNode;
  badge?: ReactNode;
  className?: string;
}

export function PageHeader({
  title,
  description,
  eyebrow,
  actions,
  backTo,
  backLabel,
  trailingBreadcrumb,
  leading,
  badge,
  className,
}: PageHeaderProps) {
  return (
    <div className={cn("space-y-2.5", className)}>
      {backTo || trailingBreadcrumb ? (
        <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-muted-foreground">
          {backTo ? (
            <Link
              to={backTo}
              className="inline-flex min-h-9 sm:min-h-0 items-center gap-1.5 font-medium text-foreground-secondary transition-colors duration-150 hover:text-foreground"
            >
              <ArrowLeft className="h-3.5 w-3.5" strokeWidth={1.5} />
              {backLabel ?? "Back"}
            </Link>
          ) : (
            <span />
          )}
          {trailingBreadcrumb}
        </div>
      ) : null}

      <div className="flex flex-col gap-3.5 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex min-w-0 items-start gap-3">
          {leading ? <div className="shrink-0 pt-0.5">{leading}</div> : null}
          <div className="min-w-0 space-y-1">
            {eyebrow ? (
              <p className="font-mono text-xs font-medium text-brand">{eyebrow}</p>
            ) : null}
            <div className="space-y-1.5">
              <h1 className="text-[22px] sm:text-[26px] font-semibold leading-tight tracking-[-0.025em] text-foreground break-words">
                {title}
              </h1>
              {badge ? (
                <div className="flex flex-wrap items-center gap-1.5">{badge}</div>
              ) : null}
            </div>
            {description ? (
              <p className="max-w-2xl text-[13.5px] leading-5 text-muted-foreground break-words">
                {description}
              </p>
            ) : null}
          </div>
        </div>
        {actions ? (
          <div className="flex flex-wrap items-center gap-2 sm:shrink-0">{actions}</div>
        ) : null}
      </div>
    </div>
  );
}
