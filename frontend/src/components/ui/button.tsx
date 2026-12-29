import { Slot } from "@radix-ui/react-slot";
import { cva, type VariantProps } from "class-variance-authority";
import type { ButtonHTMLAttributes } from "react";

import { cn } from "@/lib/utils";

const buttonStyles = cva(
  "inline-flex items-center justify-center gap-2 whitespace-nowrap rounded-[8px] text-sm font-medium transition-[color,background-color,border-color,opacity,transform] duration-150 ease-[var(--ease-out)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background disabled:pointer-events-none disabled:opacity-45 active:scale-[0.98] cursor-pointer select-none",
  {
    variants: {
      variant: {
        default:
          "bg-primary text-primary-foreground hover:opacity-90 shadow-[0_1px_2px_rgba(22,24,23,0.12)] dark:shadow-[inset_0_1px_0_rgba(255,255,255,0.18)]",
        brand:
          "bg-brand text-brand-foreground hover:opacity-92 shadow-[0_1px_2px_rgba(200,75,40,0.2)] dark:shadow-[inset_0_1px_0_rgba(255,255,255,0.16)]",
        agent:
          "border border-agent-border bg-agent-bg text-agent hover:border-agent hover:bg-agent/15",
        secondary:
          "bg-secondary text-secondary-foreground border border-border hover:bg-surface-elevated hover:border-input",
        outline:
          "border border-input bg-card text-foreground hover:bg-surface-subtle hover:border-muted-foreground/45 shadow-[0_1px_2px_rgba(22,24,23,0.03)] dark:shadow-[inset_0_1px_0_rgba(255,255,255,0.04)]",
        ghost:
          "text-foreground-secondary hover:bg-surface-subtle hover:text-foreground",
        destructive:
          "bg-destructive text-destructive-foreground hover:opacity-90",
        link: "text-brand underline-offset-4 hover:underline",
      },
      size: {
        default: "min-h-11 px-4 py-2 sm:min-h-0 sm:h-9",
        sm: "min-h-10 rounded-[8px] px-3 text-xs sm:min-h-0 sm:h-8 sm:px-3",
        lg: "min-h-11 rounded-[8px] px-5 sm:h-10",
        icon: "h-11 w-11 sm:h-8 sm:w-8",
      },
    },
    defaultVariants: {
      variant: "default",
      size: "default",
    },
  },
);

export interface ButtonProps
  extends ButtonHTMLAttributes<HTMLButtonElement>,
    VariantProps<typeof buttonStyles> {
  asChild?: boolean;
}

export function Button({
  className,
  variant,
  size,
  asChild = false,
  type = "button",
  ...props
}: ButtonProps) {
  const Comp = asChild ? Slot : "button";
  return (
    <Comp
      type={asChild ? undefined : type}
      className={cn(buttonStyles({ variant, size, className }))}
      {...props}
    />
  );
}
