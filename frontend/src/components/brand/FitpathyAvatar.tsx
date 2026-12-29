import { cn } from "@/lib/utils";

export type AgentVisualState = "idle" | "active" | "thinking" | "offline";

interface FitpathyAvatarProps {
  size?: "xs" | "sm" | "md" | "lg";
  state?: AgentVisualState;
  className?: string;
}

const AVATAR_SIZES: Record<"xs" | "sm" | "md" | "lg", string> = {
  xs: "h-3.5 w-3.5",
  sm: "h-6 w-6",
  md: "h-8 w-8",
  lg: "h-10 w-10",
};

/**
 * Fitpathy Radar Node — geometric octagon-diamond calibration mark in Electric Emerald.
 * Pure vector geometry, flat solid strokes, zero AI sparkles or neon blurs.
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
          <path
            d="M8 1.5L14.5 8L8 14.5L1.5 8L8 1.5Z"
            className={isOffline ? "stroke-muted-foreground" : "stroke-agent"}
            strokeWidth="1.5"
          />
          <rect
            x="6"
            y="6"
            width="4"
            height="4"
            rx="1"
            transform="rotate(45 8 8)"
            className={isOffline ? "fill-muted-foreground" : "fill-agent"}
          />
        </svg>
      </span>
    );
  }

  return (
    <span
      className={cn(
        "relative inline-flex shrink-0 items-center justify-center rounded-[10px] border select-none",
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
        className={cn("h-[60%] w-[60%]", isThinking && "animate-spin")}
        style={isThinking ? { animationDuration: "3.2s" } : undefined}
      >
        <path
          d="M12 2.5L21.5 12L12 21.5L2.5 12L12 2.5Z"
          stroke="currentColor"
          strokeWidth="1.65"
        />
        <path
          d="M12 7.5L16.5 12L12 16.5L7.5 12L12 7.5Z"
          fill="currentColor"
        />
      </svg>
      {!isOffline && isThinking ? (
        <span className="absolute -right-0.5 -top-0.5 h-2 w-2 rounded-full border border-card bg-agent" />
      ) : null}
    </span>
  );
}
