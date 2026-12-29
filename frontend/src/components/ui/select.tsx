import { ChevronDown } from "lucide-react";
import { forwardRef, type SelectHTMLAttributes } from "react";

import { cn } from "@/lib/utils";

export interface SelectProps extends SelectHTMLAttributes<HTMLSelectElement> {
  compact?: boolean;
  wrapperClassName?: string;
}

export const Select = forwardRef<HTMLSelectElement, SelectProps>(
  ({ className, compact = false, wrapperClassName, children, ...props }, ref) => (
    <div className={cn("relative inline-flex items-center", wrapperClassName)}>
      <select
        ref={ref}
        className={cn(
          "w-full appearance-none rounded-[10px] border border-border bg-surface-subtle pr-8 pl-3 text-foreground transition-[border-color,background-color] duration-150 hover:border-input focus-visible:bg-card focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/25 focus-visible:border-ring disabled:cursor-not-allowed disabled:opacity-50 cursor-pointer [&>option]:bg-popover [&>option]:text-popover-foreground",
          compact ? "h-10 text-sm sm:h-8 sm:text-xs rounded-[8px]" : "h-11 text-base sm:h-9 sm:text-sm",
          className,
        )}
        {...props}
      >
        {children}
      </select>
      <ChevronDown
        aria-hidden="true"
        strokeWidth={1.5}
        className="pointer-events-none absolute right-2.5 h-4 w-4 text-muted-foreground"
      />
    </div>
  ),
);

Select.displayName = "Select";
