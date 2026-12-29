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
 * Fitpathy Calibration Diamond — faceted cartographic compass rose in Veridian Pine.
 * Flat geometric strokes and solid center facet; zero AI sparkles or neon glows.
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
            d="M8 1.75L14.25 8L8 14.25L1.75 8L8 1.75Z"
            className={isOffline ? "stroke-muted-foreground" : "stroke-agent"}
            strokeWidth="1.5"
          />
          <path
            d="M8 5.25L10.75 8L8 10.75L5.25 8L8 5.25Z"
            className={isOffline ? "fill-muted-foreground" : "fill-agent"}
          />
        </svg>
      </span>
    );
  }

  return (
    <span
      className={cn(
        "relative inline-flex shrink-0 items-center justify-center rounded-[8px] border select-none",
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
        className={cn("h-[62%] w-[62%]", isThinking && "animate-spin")}
        style={isThinking ? { animationDuration: "3.6s" } : undefined}
      >
        <path
          d="M12 2.75L21.25 12L12 21.25L2.75 12L12 2.75Z"
          stroke="currentColor"
          strokeWidth="1.6"
        />
        <path
          d="M12 2.75V6.5M12 17.5V21.25M2.75 12H6.5M17.5 12H21.25"
          stroke="currentColor"
          strokeWidth="1.4"
          strokeOpacity="0.45"
        />
        <path d="M12 8.25L15.75 12L12 15.75L8.25 12L12 8.25Z" fill="currentColor" />
      </svg>
      {!isOffline && isThinking ? (
        <span className="absolute -right-0.5 -top-0.5 h-2 w-2 rounded-full border border-card bg-agent" />
      ) : null}
    </span>
  );
}
