import groups from "../usage-events.json";

export const usageConfigured = import.meta.env.VITE_USAGE_COUNTS === "true";
const KEY = "movie-vote-usage";
const allowed = new Set(Object.values(groups).flat());
const sent = new Set<string>();
let testing = new URLSearchParams(location.hash.slice(1)).get("test") === "1";
export const isTesting = () => testing;
export function enableTestMode() {
  testing = true;
}

export function privacyRequested() {
  return (
    navigator.doNotTrack === "1" ||
    (navigator as Navigator & { globalPrivacyControl?: boolean })
      .globalPrivacyControl === true
  );
}
export function usageEnabled(): boolean {
  try {
    return (
      !testing && !privacyRequested() && localStorage.getItem(KEY) !== "off"
    );
  } catch {
    return false;
  }
}
export function setUsageEnabled(enabled: boolean) {
  try {
    localStorage.setItem(KEY, enabled ? "on" : "off");
  } catch {
    /* Storage unavailable means no events. */
  }
}
export function track(event: string) {
  if (
    !allowed.has(event) ||
    !usageConfigured ||
    !usageEnabled() ||
    !import.meta.env.PROD
  )
    return;
  void fetch(`/_events/${event}`, {
    cache: "no-store",
    credentials: "omit",
    referrerPolicy: "no-referrer",
    keepalive: true,
  }).catch(() => {});
}
export function trackOnce(event: string) {
  if (sent.has(event)) return;
  sent.add(event);
  track(event);
}
export function visitSource() {
  if (new URLSearchParams(location.hash.slice(1)).has("join"))
    return "source-invite";
  if (!document.referrer) return "source-direct";
  try {
    const host = new URL(document.referrer).hostname;
    if (host === location.hostname) return "source-direct";
    if (
      /(^|\.)(google\.[a-z.]+|bing\.com|duckduckgo\.com|search\.yahoo\.com)$/.test(
        host,
      )
    )
      return "source-search";
    if (
      /(^|\.)(reddit\.com|instagram\.com|facebook\.com|x\.com|t\.co|tiktok\.com|bsky\.app)$/.test(
        host,
      )
    )
      return "source-social";
  } catch {
    return "source-direct";
  }
  return "source-external";
}
