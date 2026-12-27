import { useId } from "react";

import { cn } from "@/lib/utils";

interface FitPathMarkProps {
  size?: "xs" | "sm" | "md" | "lg";
  className?: string;
}

const MARK_SIZES: Record<"xs" | "sm" | "md" | "lg", string> = {
  xs: "h-6 w-6",
  sm: "h-7 w-7",
  md: "h-8 w-8",
  lg: "h-10 w-10",
};

/**
 * FitPath Brand Mark — precision upward trajectory forming a geometric "F"
 * anchored by an orchid target node. Works cleanly on both dark & light surfaces.
 */
export function FitPathMark({ size = "md", className }: FitPathMarkProps) {
  const uid = useId().replace(/:/g, "");
  const bgId = `fp-mark-bg-${uid}`;
  const nodeId = `fp-mark-node-${uid}`;

  return (
    <svg
      viewBox="0 0 36 36"
      fill="none"
      aria-hidden="true"
      className={cn("shrink-0 select-none", MARK_SIZES[size], className)}
    >
      <defs>
        <linearGradient id={bgId} x1="4" y1="2" x2="32" y2="34" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#8B5CF6" />
          <stop offset="100%" stopColor="#5B3DF5" />
        </linearGradient>
        <linearGradient id={nodeId} x1="21" y1="7" x2="29" y2="15" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#F472B6" />
          <stop offset="100%" stopColor="#E879F9" />
        </linearGradient>
      </defs>
      <rect x="1.5" y="1.5" width="33" height="33" rx="9.5" fill={`url(#${bgId})`} />
      <rect
        x="1.5"
        y="1.5"
        width="33"
        height="33"
        rx="9.5"
        stroke="#FFFFFF"
        strokeOpacity="0.2"
        strokeWidth="1"
      />
      <path
        d="M11 26.5V12.5C11 10.8431 12.3431 9.5 14 9.5H20.5"
        stroke="#FFFFFF"
        strokeWidth="2.9"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <path
        d="M11 18.5H19.5C21.1569 18.5 22.5 17.1569 22.5 15.5V13.5"
        stroke="#FFFFFF"
        strokeOpacity="0.88"
        strokeWidth="2.6"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <circle
        cx="25.25"
        cy="10.75"
        r="3.25"
        fill={`url(#${nodeId})`}
        stroke="#FFFFFF"
        strokeWidth="1.5"
      />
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
      ? "text-xl font-extrabold"
      : size === "sm"
        ? "text-sm font-bold"
        : "text-[15px] font-extrabold";

  return (
    <span className={cn("inline-flex items-center gap-2.5", className)}>
      <FitPathMark size={markSize} />
      <span className="flex flex-col leading-none">
        <span className={cn("font-display tracking-tight text-foreground", titleClass)}>
          Fit<span className="text-primary">Path</span>
        </span>
        {subtitle ? (
          <span className="mt-1 font-sans text-[10px] font-medium tracking-wide text-muted-foreground">
            {subtitle}
          </span>
        ) : null}
      </span>
    </span>
  );
}
