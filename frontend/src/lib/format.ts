import { format, formatDistanceToNow } from "date-fns";

export function formatRelativeTime(iso: string | null | undefined): string {
  if (!iso) return "Never";
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "Invalid date";
  return formatDistanceToNow(date, { addSuffix: true });
}

/**
 * Compact relative timestamp for dense tables, cards, and timelines (e.g. "9h ago", "in 15m").
 * Always pair with `title={formatAbsoluteTime(iso)}` for exact timestamps on hover.
 */
export function formatCompactRelativeTime(iso: string | null | undefined): string {
  if (!iso) return "Never";
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "Invalid date";
  const diffSec = Math.round((date.getTime() - Date.now()) / 1000);
  const absSec = Math.abs(diffSec);

  if (absSec < 45) return diffSec <= 0 ? "just now" : "in <1m";
  const mins = Math.round(absSec / 60);
  if (mins < 60) return diffSec < 0 ? `${mins}m ago` : `in ${mins}m`;
  const hours = Math.round(absSec / 3600);
  if (hours < 24) return diffSec < 0 ? `${hours}h ago` : `in ${hours}h`;
  const days = Math.round(absSec / 86400);
  if (days < 30) return diffSec < 0 ? `${days}d ago` : `in ${days}d`;
  const months = Math.round(days / 30);
  if (months < 12) return diffSec < 0 ? `${months}mo ago` : `in ${months}mo`;
  const years = Math.round(days / 365);
  return diffSec < 0 ? `${years}y ago` : `in ${years}y`;
}

export function formatAbsoluteTime(iso: string | null | undefined): string {
  if (!iso) return "—";
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "—";
  return format(date, "MMM d, yyyy HH:mm:ss");
}

export function formatDurationMs(startedAt: string, finishedAt: string | null | undefined): string {
  if (!finishedAt) return "Running…";
  const ms = new Date(finishedAt).getTime() - new Date(startedAt).getTime();
  if (Number.isNaN(ms) || ms < 0) return "—";
  if (ms < 1000) return `${ms}ms`;
  const seconds = ms / 1000;
  if (seconds < 60) return `${seconds.toFixed(1)}s`;
  const mins = Math.floor(seconds / 60);
  const rem = Math.round(seconds % 60);
  return `${mins}m ${rem}s`;
}

export function formatInterval(minutes: number): string {
  if (minutes < 60) return `${minutes}m`;
  if (minutes % 1440 === 0) {
    const days = minutes / 1440;
    return days === 1 ? "1 day" : `${days} days`;
  }
  if (minutes % 60 === 0) {
    const hours = minutes / 60;
    return hours === 1 ? "1 hour" : `${hours} hours`;
  }
  const hours = Math.floor(minutes / 60);
  const rem = minutes % 60;
  return `${hours}h ${rem}m`;
}

/**
 * Formats optional ATS salary metadata cleanly in compact tabular notation
 * (e.g. "€75k–€95k / yr" or "$120k+ / yr").
 */
function parseFiniteNumber(value: number | string | null | undefined): number | null {
  if (value == null || value === "") return null;
  const parsed = typeof value === "number" ? value : Number(value);
  return Number.isFinite(parsed) ? parsed : null;
}

export function formatSalaryRange(
  min?: number | string | null,
  max?: number | string | null,
  currency?: string | null,
  interval?: string | null,
): string | null {
  const minVal = parseFiniteNumber(min);
  const maxVal = parseFiniteNumber(max);
  if (minVal == null && maxVal == null) return null;
  const code = (currency || "USD").toUpperCase();
  const sym =
    code === "EUR"
      ? "€"
      : code === "GBP"
        ? "£"
        : code === "USD"
          ? "$"
          : `${code} `;
  const fmt = (n: number) =>
    n >= 1000 ? `${Math.round(n / 1000)}k` : String(Math.round(n));
  const suffix =
    interval === "year" || interval === "annual"
      ? "/yr"
      : interval === "month"
        ? "/mo"
        : interval === "hour"
          ? "/hr"
          : "";
  if (minVal != null && maxVal != null && minVal !== maxVal) {
    return `${sym}${fmt(minVal)}–${sym}${fmt(maxVal)}${suffix}`;
  }
  const val = minVal ?? maxVal!;
  return `${sym}${fmt(val)}${suffix}`;
}

export function isNewWithinHours(iso: string | null | undefined, hours = 24): boolean {
  if (!iso) return false;
  const ms = Date.now() - new Date(iso).getTime();
  return !Number.isNaN(ms) && ms >= 0 && ms <= hours * 3600 * 1000;
}

/**
 * Converts a UTC/ISO timestamp into local `YYYY-MM-DDTHH:mm` format suitable
 * for `<input type="datetime-local">` without timezone drift.
 */
export function isoToLocalDatetimeInput(iso: string | null | undefined): string {
  if (!iso) return "";
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "";
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

/**
 * Safe clipboard copy that handles mobile/non-HTTPS environments gracefully.
 */
export async function copyTextToClipboard(text: string): Promise<boolean> {
  if (!text) return false;
  try {
    if (navigator.clipboard && typeof navigator.clipboard.writeText === "function") {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {
    // Fall through to legacy textarea copy fallback
  }

  try {
    const textarea = document.createElement("textarea");
    textarea.value = text;
    textarea.setAttribute("readonly", "");
    textarea.style.position = "fixed";
    textarea.style.opacity = "0";
    document.body.appendChild(textarea);
    textarea.select();
    const ok = document.execCommand("copy");
    textarea.remove();
    return ok;
  } catch {
    return false;
  }
}
