import { cn } from "@/lib/utils";

interface FitPathMarkProps {
  size?: "xs" | "sm" | "md" | "lg" | "xl";
  variant?: "badge" | "glyph";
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
 * FitPath Wayfinder Aperture Mark:
 * Two symmetric alignment brackets ("Fit") frame a 45° ascending compass
 * trajectory ("Path") in Signal Terracotta. Crisp geometry from 16px to 64px,
 * zero gradients, zero glows, adapts cleanly to light and dark themes.
 */
export function FitPathMark({
  size = "md",
  variant = "badge",
  className,
}: FitPathMarkProps) {
  if (variant === "glyph") {
    return (
      <svg
        viewBox="0 0 24 24"
        fill="none"
        aria-hidden="true"
        className={cn("shrink-0 select-none", MARK_SIZES[size], className)}
      >
        <path
          d="M4.75 10.5V5.5C4.75 5.08579 5.08579 4.75 5.5 4.75H10.5"
          className="stroke-foreground"
          strokeWidth="2.35"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
        <path
          d="M19.25 13.5V18.5C19.25 18.9142 18.9142 19.25 18.5 19.25H13.5"
          className="stroke-foreground"
          strokeWidth="2.35"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
        <path
          d="M5.25 18.75L18.5 5.5"
          className="stroke-brand"
          strokeWidth="2.5"
          strokeLinecap="round"
        />
        <path
          d="M13.25 4.75H18.5C18.9142 4.75 19.25 5.08579 19.25 5.5V10.75"
          className="stroke-brand"
          strokeWidth="2.35"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      </svg>
    );
  }

  return (
    <svg
      viewBox="0 0 32 32"
      fill="none"
      aria-hidden="true"
      className={cn("shrink-0 select-none", MARK_SIZES[size], className)}
    >
      <rect width="32" height="32" rx="8" className="fill-foreground" />
      <path
        d="M8.5 14.25V9.25C8.5 8.83579 8.83579 8.5 9.25 8.5H14.25"
        className="stroke-background"
        strokeWidth="2.75"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <path
        d="M23.5 17.75V22.75C23.5 23.1642 23.1642 23.5 22.75 23.5H17.75"
        className="stroke-background"
        strokeWidth="2.75"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <path
        d="M9 23L22.75 9.25"
        className="stroke-brand"
        strokeWidth="2.9"
        strokeLinecap="round"
      />
      <path
        d="M17.25 8.5H22.75C23.1642 8.5 23.5 8.83579 23.5 9.25V14.75"
        className="stroke-brand"
        strokeWidth="2.75"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

interface FitPathWordmarkProps {
  size?: "sm" | "md" | "lg";
  subtitle?: string;
  className?: string;
}

export function FitPathWordmark({
  size = "md",
  subtitle,
  className,
}: FitPathWordmarkProps) {
  const markSize = size === "lg" ? "lg" : size === "sm" ? "sm" : "md";
  const titleClass =
    size === "lg"
      ? "text-[19px] font-semibold tracking-[-0.025em]"
      : size === "sm"
        ? "text-[15px] font-semibold tracking-[-0.02em]"
        : "text-[17px] font-semibold tracking-[-0.022em]";

  return (
    <span className={cn("inline-flex items-center gap-2.5 select-none", className)}>
      <FitPathMark size={markSize} />
      <span className="flex flex-col leading-none">
        <span className={cn("text-foreground", titleClass)}>
          Fit<span className="font-normal text-foreground-secondary">Path</span>
        </span>
        {subtitle ? (
          <span className="mt-1 font-mono text-[11px] font-normal text-muted-foreground">
            {subtitle}
          </span>
        ) : null}
      </span>
    </span>
  );
}
