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
  className?: string;
}

export function SegmentedTabs<T extends string>({
  items,
  value,
  onChange,
  ariaLabel,
  className,
}: SegmentedTabsProps<T>) {
  return (
    <div className={cn("relative", className)}>
      <div
        role="tablist"
        aria-label={ariaLabel}
        className="no-scrollbar flex items-center gap-1 overflow-x-auto rounded-lg border border-border bg-card p-1"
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
                "inline-flex min-h-9 sm:min-h-0 sm:h-8 shrink-0 items-center gap-2 rounded-md px-3 text-sm transition-[color,background-color,border-color] duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring cursor-pointer",
                active
                  ? "fp-nav-active border border-border font-medium text-foreground"
                  : "border border-transparent font-normal text-muted-foreground hover:bg-surface-subtle hover:text-foreground",
              )}
            >
              <span>{item.label}</span>
              {item.count !== undefined ? (
                <span
                  className={cn(
                    "font-mono text-xs tabular-nums",
                    active ? "text-foreground-secondary" : "text-muted-foreground",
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
