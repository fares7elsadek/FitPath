import { cn } from "@/lib/utils";

export interface SegmentedTabItem<T extends string> {
  id: T;
  label: string;
  count?: number;
}

interface SegmentedTabsProps<T extends string> {
  items: Array<SegmentedTabItem<T>>;
  value: T;
  onChange: (next: T) => void;
  ariaLabel: string;
  variant?: "pill" | "underline";
  className?: string;
}

export function SegmentedTabs<T extends string>({
  items,
  value,
  onChange,
  ariaLabel,
  variant = "pill",
  className,
}: SegmentedTabsProps<T>) {
  if (variant === "underline") {
    return (
      <div className={cn("relative border-b border-border", className)}>
        <div
          role="tablist"
          aria-label={ariaLabel}
          className="no-scrollbar -mb-px flex items-center gap-1 overflow-x-auto sm:gap-2"
        >
          {items.map((item) => {
            const active = value === item.id;
            return (
              <button
                key={item.id}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => onChange(item.id)}
                className={cn(
                  "relative inline-flex min-h-11 sm:min-h-0 sm:h-10 shrink-0 items-center gap-2 border-b-2 px-3 text-sm transition-[color,border-color] duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring cursor-pointer",
                  active
                    ? "border-brand font-medium text-foreground"
                    : "border-transparent font-normal text-muted-foreground hover:border-input hover:text-foreground",
                )}
              >
                <span>{item.label}</span>
                {item.count !== undefined ? (
                  <span
                    className={cn(
                      "rounded-[5px] px-1.5 py-0.5 font-mono text-[11px] leading-none tabular-nums",
                      active
                        ? "bg-brand-subtle text-brand"
                        : "bg-surface-subtle text-muted-foreground",
                    )}
                  >
                    {item.count}
                  </span>
                ) : null}
              </button>
            );
          })}
        </div>
      </div>
    );
  }

  return (
    <div className={cn("relative", className)}>
      <div
        role="tablist"
        aria-label={ariaLabel}
        className="no-scrollbar inline-flex max-w-full items-center gap-1 overflow-x-auto rounded-[12px] border border-border bg-surface-subtle p-1"
      >
        {items.map((item) => {
          const active = value === item.id;
          return (
            <button
              key={item.id}
              type="button"
              role="tab"
              aria-selected={active}
              onClick={() => onChange(item.id)}
              className={cn(
                "inline-flex min-h-9 sm:min-h-0 sm:h-8 shrink-0 items-center gap-2 rounded-[8px] px-3 text-[13px] transition-[color,background-color] duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring cursor-pointer",
                active
                  ? "fp-nav-active font-medium text-foreground"
                  : "font-normal text-foreground-secondary hover:bg-surface-elevated/60 hover:text-foreground",
              )}
            >
              <span>{item.label}</span>
              {item.count !== undefined ? (
                <span
                  className={cn(
                    "rounded-[5px] px-1.5 py-0.5 font-mono text-[11px] leading-none tabular-nums",
                    active
                      ? "bg-brand-subtle text-brand"
                      : "bg-background/60 text-muted-foreground",
                  )}
                >
                  {item.count}
                </span>
              ) : null}
            </button>
          );
        })}
      </div>
    </div>
  );
}
