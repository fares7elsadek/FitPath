import { useId } from "react";

import { cn } from "@/lib/utils";

export type AgentVisualState = "idle" | "active" | "thinking" | "offline";

interface FitpathyAvatarProps {
  size?: "xs" | "sm" | "md" | "lg";
  state?: AgentVisualState;
  className?: string;
}

const AVATAR_SIZES: Record<"xs" | "sm" | "md" | "lg", string> = {
  xs: "h-4 w-4",
  sm: "h-6 w-6",
  md: "h-8 w-8",
  lg: "h-11 w-11",
};

/**
 * Fitpathy AI Agent Emblem — a distinctive geometric visor-core assistant identity.
 * Communicates autonomous precision without falling back to a generic robot emoji.
 * Animations strictly reflect real backend activity (`state="thinking"`).
 */
export function FitpathyAvatar({
  size = "md",
  state = "active",
  className,
}: FitpathyAvatarProps) {
  const uid = useId().replace(/:/g, "");
  const shellId = `fitpathy-shell-${uid}`;
  const visorId = `fitpathy-visor-${uid}`;
  const isOffline = state === "offline";
  const isThinking = state === "thinking";

  return (
    <span
      className={cn(
        "relative inline-flex shrink-0 items-center justify-center select-none",
        AVATAR_SIZES[size],
        className,
      )}
      aria-hidden="true"
    >
      <svg viewBox="0 0 40 40" fill="none" className="h-full w-full">
        <defs>
          <linearGradient id={shellId} x1="4" y1="4" x2="36" y2="36" gradientUnits="userSpaceOnUse">
            <stop offset="0%" stopColor={isOffline ? "#475569" : "#A855F7"} />
            <stop offset="55%" stopColor={isOffline ? "#334155" : "#7C3AED"} />
            <stop offset="100%" stopColor={isOffline ? "#1E293B" : "#DB2777"} />
          </linearGradient>
          <linearGradient id={visorId} x1="11" y1="15" x2="29" y2="25" gradientUnits="userSpaceOnUse">
            <stop offset="0%" stopColor="#F5F3FF" />
            <stop offset="100%" stopColor="#F0ABFC" />
          </linearGradient>
        </defs>

        {/* Outer hexagonal-squircle neural chassis */}
        <path
          d="M20 2.5L33.5 9.8C35.2 10.7 36.2 12.5 36.2 14.4V25.6C36.2 27.5 35.2 29.3 33.5 30.2L20 37.5L6.5 30.2C4.8 29.3 3.8 27.5 3.8 25.6V14.4C3.8 12.5 4.8 10.7 6.5 9.8L20 2.5Z"
          fill={`url(#${shellId})`}
        />
        <path
          d="M20 3.3L33 10.4C34.5 11.2 35.4 12.7 35.4 14.4V25.6C35.4 27.3 34.5 28.8 33 29.6L20 36.7L7 29.6C5.5 28.8 4.6 27.3 4.6 25.6V14.4C4.6 12.7 5.5 11.2 7 10.4L20 3.3Z"
          stroke="#FFFFFF"
          strokeOpacity="0.22"
          strokeWidth="1.2"
        />

        {/* Inner dark optical visor */}
        <rect x="9.5" y="13.5" width="21" height="13" rx="6.5" fill="#0E1217" fillOpacity="0.88" />
        <rect
          x="9.5"
          y="13.5"
          width="21"
          height="13"
          rx="6.5"
          stroke="#E9D5FF"
          strokeOpacity="0.3"
          strokeWidth="1"
        />

        {/* Expressive optical sensor eyes + subtle neural bridge */}
        <circle
          cx="15.8"
          cy="20"
          r="2.3"
          fill={isOffline ? "#64748B" : `url(#${visorId})`}
          className={isThinking ? "animate-pulse" : undefined}
        />
        <circle
          cx="24.2"
          cy="20"
          r="2.3"
          fill={isOffline ? "#64748B" : `url(#${visorId})`}
          className={isThinking ? "animate-pulse" : undefined}
        />
        <path
          d="M18.6 20H21.4"
          stroke={isOffline ? "#475569" : "#E879F9"}
          strokeWidth="1.5"
          strokeLinecap="round"
        />

        {/* Crown signal node */}
        <circle cx="20" cy="8.5" r="1.6" fill={isOffline ? "#94A3B8" : "#F5D0FE"} />
      </svg>

      {isThinking ? (
        <span className="absolute -right-0.5 -top-0.5 flex h-2.5 w-2.5">
          <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-agent opacity-75" />
          <span className="relative inline-flex h-2.5 w-2.5 rounded-full border border-background bg-agent" />
        </span>
      ) : null}
    </span>
  );
}
