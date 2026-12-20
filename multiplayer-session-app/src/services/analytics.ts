export type UsageEvent =
  | "visit"
  | "room-created"
  | "room-joined"
  | "session-started"
  | "session-completed"
  | "match-found"
  | "connection-failed";
export const usageConfigured = import.meta.env.VITE_USAGE_COUNTS === "true";
const KEY = "movie-vote-usage";
export function usageEnabled(): boolean {
  try {
    return localStorage.getItem(KEY) !== "off" && navigator.doNotTrack !== "1";
  } catch {
    return false;
  }
}
export function setUsageEnabled(enabled: boolean) {
  try {
    localStorage.setItem(KEY, enabled ? "on" : "off");
  } catch {
    /* optional */
  }
}
export function track(event: UsageEvent) {
  if (!usageConfigured || !usageEnabled() || !import.meta.env.PROD) return;
  // Fixed event name only. No room codes, preferences, names or visitor IDs.
  void fetch(`/_events/${event}`, {
    cache: "no-store",
    credentials: "omit",
    referrerPolicy: "no-referrer",
    keepalive: true,
  }).catch(() => {});
}
