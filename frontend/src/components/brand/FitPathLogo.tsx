import { cn } from "@/lib/utils";

interface FitPathMarkProps {
  size?: "xs" | "sm" | "md" | "lg";
  className?: string;
}

const MARK_SIZES: Record<"xs" | "sm" | "md" | "lg", string> = {
  xs: "h-5 w-5",
  sm: "h-6 w-6",
  md: "h-7 w-7",
  lg: "h-9 w-9",
};

/**
 * FitPath Brand Mark — flat geometric trajectory "F" with a single calibrated
 * waypoint node. No gradients, no glows, legible down to 16px on dark & light.
 */
export function FitPathMark({ size = "md", className }: FitPathMarkProps) {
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
        rx="7.5"
        className="fill-card stroke-input"
        strokeWidth="1"
      />
      <path
        d="M10 23V11.5C10 10.1193 11.1193 9 12.5 9H18.5"
        className="stroke-foreground"
        strokeWidth="2.3"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <path
        d="M10 16.5H17C18.3807 16.5 19.5 15.3807 19.5 14V13"
        className="stroke-foreground-secondary"
        strokeWidth="2.1"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <circle cx="22.5" cy="9" r="2.6" className="fill-brand" />
    </svg>
  );
}

interface FitPathWordmarkProps {
  size?: "sm" | "md" | "lg";
  subtitle?: string;
  className?: string;
}

export function FitPathWordmark({ size = "md", subtitle, className }: FitPathWordmarkProps) {
  const markSize = size === "lg" ? "lg" : size === "sm" ? "sm" : "md";
  const titleClass =
    size === "lg"
      ? "text-lg font-semibold"
      : size === "sm"
        ? "text-sm font-semibold"
        : "text-base font-semibold";

  return (
    <span className={cn("inline-flex items-center gap-2.5", className)}>
      <FitPathMark size={markSize} />
      <span className="flex flex-col leading-none">
        <span className={cn("text-foreground", titleClass)}>FitPath</span>
        {subtitle ? (
          <span className="mt-1 text-xs font-normal text-muted-foreground">{subtitle}</span>
        ) : null}
      </span>
    </span>
  );
}
