import { afterEach, beforeEach, expect, it, vi } from "vitest";

beforeEach(() => {
  vi.resetModules();
  vi.stubEnv("VITE_USAGE_COUNTS", "true");
  vi.stubEnv("PROD", true);
  vi.stubGlobal("fetch", vi.fn().mockResolvedValue({ ok: true }));
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
  localStorage.clear();
  history.replaceState(null, "", "/");
});
it("blocks unrecognized values and sends fixed categories without browser credentials", async () => {
  const a = await import("./analytics");
  a.track("country-GB?private=1");
  a.track("service-unknown");
  a.trackOnce("poster-error");
  a.trackOnce("poster-error");
  expect(fetch).toHaveBeenCalledTimes(1);
  expect(fetch).toHaveBeenCalledWith(
    "/_events/poster-error",
    expect.objectContaining({
      credentials: "omit",
      referrerPolicy: "no-referrer",
    }),
  );
  a.setUsageEnabled(false);
  a.track("visit");
  expect(fetch).toHaveBeenCalledTimes(1);
});
it("test invitations suppress counting before first render without changing preferences", async () => {
  history.replaceState(null, "", "/#join=demo&test=1");
  const a = await import("./analytics");
  a.track("visit");
  a.track("join-attempt");
  expect(fetch).not.toHaveBeenCalled();
  expect(localStorage.length).toBe(0);
});
it("respects privacy signals regardless of a saved opt-in", async () => {
  vi.stubGlobal("navigator", { globalPrivacyControl: true });
  const a = await import("./analytics");
  a.setUsageEnabled(true);
  a.track("visit");
  expect(fetch).not.toHaveBeenCalled();
});
