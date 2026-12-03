const integer = new Intl.NumberFormat("en-US");

export function formatInt(value: number | null | undefined): string {
  return value == null ? "–" : integer.format(value);
}

export function winRate(won: number, lost: number): string {
  const total = won + lost;
  return total ? `${Math.round((won / total) * 100)}%` : "–";
}

export function percent(part: number, whole: number, digits = 1): string {
  if (!whole) return "0%";
  return `${((part / whole) * 100).toFixed(digits)}%`;
}

export function signed(value: number): string {
  if (value > 0) return `+${integer.format(value)}`;
  if (value < 0) return `−${integer.format(Math.abs(value))}`;
  return "0";
}

/** "just now", "4 min ago", "3 h ago", "2 days ago". Rendered on the server only. */
export function timeAgo(date: Date | null | undefined, now = Date.now()): string {
  if (!date) return "never";
  const seconds = Math.max(0, Math.round((now - date.getTime()) / 1000));
  if (seconds < 60) return "just now";
  const minutes = Math.round(seconds / 60);
  if (minutes < 60) return `${minutes} min ago`;
  const hours = Math.round(minutes / 60);
  if (hours < 48) return `${hours} h ago`;
  return `${Math.round(hours / 24)} days ago`;
}

export function formatDate(date: Date | null | undefined): string {
  if (!date) return "–";
  return date.toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric", timeZone: "UTC" });
}
