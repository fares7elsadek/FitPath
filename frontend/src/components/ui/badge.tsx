import { cva, type VariantProps } from "class-variance-authority";
import type { HTMLAttributes } from "react";

import { cn } from "@/lib/utils";

const badgeStyles = cva(
  "inline-flex items-center gap-1.5 whitespace-nowrap rounded-[6px] border px-2 py-0.5 text-xs font-medium leading-4 transition-colors duration-150",
  {
    variants: {
      variant: {
        default: "border-brand-border bg-brand-subtle text-brand",
        secondary: "border-border bg-surface-elevated/80 text-foreground-secondary",
        outline: "border-border bg-transparent text-foreground-secondary",
        success: "border-status-success-border bg-status-success-bg text-status-success",
        info: "border-status-info-border bg-status-info-bg text-status-info",
        warning: "border-status-warning-border bg-status-warning-bg text-status-warning",
        danger: "border-status-danger-border bg-status-danger-bg text-status-danger",
        fitpathy: "border-agent-border bg-agent-bg text-agent",
        muted: "border-border bg-surface-subtle text-muted-foreground",
      },
    },
    defaultVariants: {
      variant: "secondary",
    },
  },
);

export interface BadgeProps
  extends HTMLAttributes<HTMLSpanElement>,
    VariantProps<typeof badgeStyles> {}

export function Badge({ className, variant, ...props }: BadgeProps) {
  return <span className={cn(badgeStyles({ variant }), className)} {...props} />;
}
