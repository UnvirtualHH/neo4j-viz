export type TimeAgoUnit = "seconds" | "minutes" | "hours";

/**
 * Formats a timestamp relative to now. Recent times are passed to `format`
 * so the caller can translate the unit; older ones become a plain date.
 */
export function formatTimeAgo(
  timestamp: number,
  format: (unit: TimeAgoUnit, count: number) => string
): string {
  const seconds = Math.floor((Date.now() - timestamp) / 1000);

  if (seconds < 60) return format("seconds", seconds);
  if (seconds < 3600) return format("minutes", Math.floor(seconds / 60));
  if (seconds < 86400) return format("hours", Math.floor(seconds / 3600));

  const date = new Date(timestamp);
  return date.toLocaleDateString();
}
