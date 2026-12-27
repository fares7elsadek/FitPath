import { cva, type VariantProps } from "class-variance-authority";
import type { HTMLAttributes } from "react";

import { cn } from "@/lib/utils";

const badgeStyles = cva(
  "inline-flex items-center gap-1.5 whitespace-nowrap rounded-full border px-2.5 py-0.5 text-xs font-medium transition-colors",
  {
    variants: {
      variant: {
        default: "border-transparent bg-primary/15 text-primary",
        secondary: "border-transparent bg-secondary text-secondary-foreground",
        outline: "border-border bg-card text-foreground",
        success:
          "border-status-success-border bg-status-success-bg text-status-success",
        info: "border-status-info-border bg-status-info-bg text-status-info",
        warning:
          "border-status-warning-border bg-status-warning-bg text-status-warning",
        danger:
          "border-status-danger-border bg-status-danger-bg text-status-danger",
        fitpathy:
          "border-primary/35 bg-primary/10 text-primary",
        muted: "border-border/80 bg-muted text-muted-foreground",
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
