import { cn } from "@/lib/utils";

interface FitPathMarkProps {
  size?: "xs" | "sm" | "md" | "lg" | "xl";
  framed?: boolean;
  className?: string;
}

const MARK_SIZES: Record<"xs" | "sm" | "md" | "lg" | "xl", string> = {
  xs: "h-5 w-5",
  sm: "h-6 w-6",
  md: "h-7 w-7",
  lg: "h-9 w-9",
  xl: "h-11 w-11",
};

/**
 * FitPath Interlocking Pathfinder Mark:
 * Three crisp geometric polygons form an ascending career trajectory locking
 * into a vibrant Signal Coral directional chevron. Frameless by default for
 * sharp developer chrome; optional framed tile for favicons & splash states.
 */
export function FitPathMark({
  size = "md",
  framed = false,
  className,
}: FitPathMarkProps) {
  if (framed) {
    return (
      <svg
        viewBox="0 0 32 32"
        fill="none"
        aria-hidden="true"
        className={cn("shrink-0 select-none", MARK_SIZES[size], className)}
      >
        <rect
          x="0.5"
          y="0.5"
          width="31"
          height="31"
          rx="8"
          className="fill-card stroke-input"
          strokeWidth="1"
        />
        <path d="M5.5 11H9V16.5L5.5 20V11Z" className="fill-muted-foreground/50" />
        <path d="M5.5 23L16 12.5L19.5 16L9 26.5L5.5 23Z" className="fill-foreground" />
        <path d="M10.5 5.5H26.5V21.5H21.25V10.75H10.5V5.5Z" className="fill-brand" />
      </svg>
    );
  }

  return (
    <svg
      viewBox="0 0 28 28"
      fill="none"
      aria-hidden="true"
      className={cn("shrink-0 select-none", MARK_SIZES[size], className)}
    >
      <path d="M3.5 9H7V14.5L3.5 18V9Z" className="fill-muted-foreground/50" />
      <path d="M3.5 21L14 10.5L17.5 14L7 24.5L3.5 21Z" className="fill-foreground" />
      <path d="M8.5 3.5H24.5V19.5H19.25V8.75H8.5V3.5Z" className="fill-brand" />
    </svg>
  );
}

interface FitPathWordmarkProps {
  size?: "sm" | "md" | "lg";
  subtitle?: string;
  compact?: boolean;
  className?: string;
}

export function FitPathWordmark({
  size = "md",
  subtitle,
  compact = false,
  className,
}: FitPathWordmarkProps) {
  const markSize = size === "lg" ? "lg" : size === "sm" ? "sm" : "md";
  const titleClass =
    size === "lg"
      ? "text-xl font-semibold tracking-[-0.03em]"
      : size === "sm"
        ? "text-[15px] font-semibold tracking-[-0.025em]"
        : "text-[17px] font-semibold tracking-[-0.028em]";

  return (
    <span className={cn("inline-flex items-center gap-2.5 select-none", className)}>
      <FitPathMark size={markSize} framed={size === "lg"} />
      {!compact ? (
        <span className="flex flex-col leading-none">
          <span className={cn("inline-flex items-baseline text-foreground", titleClass)}>
            <span>fit</span>
            <span className="text-foreground-secondary font-medium">path</span>
            <span className="ml-0.5 h-1.5 w-1.5 rounded-full bg-brand" aria-hidden="true" />
          </span>
          {subtitle ? (
            <span className="mt-1 font-mono text-[11px] font-normal text-muted-foreground">
              {subtitle}
            </span>
          ) : null}
        </span>
      ) : null}
    </span>
  );
}
