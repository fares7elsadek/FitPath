import { useEffect, useState } from "react";

/**
 * Subscribes to a CSS media query. Returns `defaultValue` when `matchMedia`
 * is unavailable (e.g. SSR or jsdom unit tests).
 */
export function useMediaQuery(query: string, defaultValue = false): boolean {
  const [matches, setMatches] = useState<boolean>(() => {
    if (typeof window === "undefined" || typeof window.matchMedia !== "function") {
      return defaultValue;
    }
    return window.matchMedia(query).matches;
  });

  useEffect(() => {
    if (typeof window === "undefined" || typeof window.matchMedia !== "function") {
      return;
    }
    const mq = window.matchMedia(query);
    setMatches(mq.matches);

    const handleChange = (event: MediaQueryListEvent) => {
      setMatches(event.matches);
    };
    mq.addEventListener("change", handleChange);
    return () => mq.removeEventListener("change", handleChange);
  }, [query]);

  return matches;
}

/** True below the Tailwind `md` breakpoint (< 768px). */
export function useIsMobile(): boolean {
  return useMediaQuery("(max-width: 767px)", false);
}

/** True below the Tailwind `lg` breakpoint (< 1024px). */
export function useIsCompactViewport(): boolean {
  return useMediaQuery("(max-width: 1023px)", false);
}
