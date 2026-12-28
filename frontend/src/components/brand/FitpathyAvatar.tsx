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
  lg: "h-10 w-10",
};

/**
 * Fitpathy emblem — flat, geometric calibration lens mark.
 * Uses solid surface + crisp stroke; no gradients, no glowing visor, no looping pings.
 */
export function FitpathyAvatar({
  size = "md",
  state = "active",
  className,
}: FitpathyAvatarProps) {
  const isOffline = state === "offline";
  const isThinking = state === "thinking";
  const isCompact = size === "xs";

  if (isCompact) {
    return (
      <span
        className={cn(
          "inline-flex shrink-0 items-center justify-center select-none",
          AVATAR_SIZES[size],
          className,
        )}
        aria-hidden="true"
      >
        <svg viewBox="0 0 16 16" fill="none" className="h-full w-full">
          <circle
            cx="8"
            cy="8"
            r="6"
            className={isOffline ? "stroke-muted-foreground" : "stroke-agent"}
            strokeWidth="1.5"
          />
          <circle
            cx="8"
            cy="8"
            r="2.2"
            className={isOffline ? "fill-muted-foreground" : "fill-agent"}
          />
        </svg>
      </span>
    );
  }

  return (
    <span
      className={cn(
        "relative inline-flex shrink-0 items-center justify-center rounded-lg border select-none",
        isOffline
          ? "border-border bg-surface-subtle text-muted-foreground"
          : "border-agent-border bg-agent-bg text-agent",
        AVATAR_SIZES[size],
        className,
      )}
      aria-hidden="true"
    >
      <svg
        viewBox="0 0 24 24"
        fill="none"
        className={cn("h-4/6 w-4/6", isThinking && "animate-spin")}
        style={isThinking ? { animationDuration: "3.2s" } : undefined}
      >
        <circle cx="12" cy="12" r="8" stroke="currentColor" strokeWidth="1.6" strokeOpacity="0.45" />
        <path
          d="M12 4V7M12 17V20M4 12H7M17 12H20"
          stroke="currentColor"
          strokeWidth="1.6"
          strokeLinecap="round"
        />
        <circle cx="12" cy="12" r="2.6" fill="currentColor" />
      </svg>
      {!isOffline && isThinking ? (
        <span className="absolute -right-0.5 -top-0.5 h-2 w-2 rounded-full border border-card bg-agent" />
      ) : null}
    </span>
  );
}
