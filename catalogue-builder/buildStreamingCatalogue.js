import fs from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { setTimeout as delay } from "node:timers/promises";
import { validateCatalogue } from "./buildCatalogue.js";

const CORE_REGIONS = {
  GB: "United Kingdom",
  AR: "Argentina",
  US: "United States",
};
const SERVICES = ["netflix", "prime", "disney", "apple"];
const BUDGET_PATH = fileURLToPath(
  new URL("../.private/movie-night-requests.json", import.meta.url),
);
const MAX_REQUESTS = 300;
const ROLLING_BUDGET = 950; // Reserve headroom within the free plan's 1,000 requests.

export function normalizeStreamingTitle(
  show,
  country,
  collection,
  services,
  now = Date.now(),
) {
  if (show?.showType !== "movie" || !show.id || !show.title || !show.overview)
    return null;
  const offers = {};
  for (const option of show.streamingOptions?.[country.toLowerCase()] ?? []) {
    const id = option.service?.id;
    if (
      option.type !== "subscription" ||
      !services.includes(id) ||
      (option.expiresOn && option.expiresOn * 1000 <= now)
    )
      continue;
    offers[id] = {
      ...(option.link?.startsWith("https://") ? { link: option.link } : {}),
      ...(option.expiresOn ? { expires: option.expiresOn } : {}),
    };
  }
  const available = Object.keys(offers);
  const posterUrl = show.imageSet?.verticalPoster?.w360;
  if (!available.length || !posterUrl?.startsWith("https://")) return null;
  return {
    id: `motn-${show.id}`,
    title: show.title,
    year: show.releaseYear ?? null,
    runtimeMin: show.runtime ?? null,
    overview: show.overview,
    posterUrl,
    genreNames: (show.genres ?? [])
      .map((g) => g.name)
      .filter((n) => typeof n === "string"),
    userRating: Number.isFinite(show.rating) ? show.rating / 10 : null,
    criticScore: null,
    imdbId: show.imdbId ?? null,
    tmdbId: show.tmdbId ?? null,
    availability: { [country]: available },
    offers: { [country]: offers },
    collections: { [country]: [collection] },
  };
}

export function mergeStreamingTitle(existing, incoming) {
  if (!existing) return incoming;
  for (const [region, providers] of Object.entries(incoming.availability)) {
    existing.offers[region] = {
      ...existing.offers[region],
      ...incoming.offers[region],
    };
    existing.availability[region] = [
      ...new Set([...(existing.availability[region] ?? []), ...providers]),
    ];
    existing.collections[region] = [
      ...new Set([
        ...(existing.collections[region] ?? []),
        ...incoming.collections[region],
      ]),
    ];
  }
  return existing;
}

export async function buildStreamingCatalogue({
  apiKey,
  output,
  fetchImpl = fetch,
  wait = delay,
  budgetPath = BUDGET_PATH,
}) {
  if (!apiKey) throw new Error("STREAMING_AVAILABILITY_API_KEY is required");
  await fs.mkdir(path.dirname(budgetPath), { recursive: true });
  const lockPath = `${budgetPath}.lock`;
  const lock = await fs.open(lockPath, "wx").catch(() => {
    throw new Error(
      "Another Movie of the Night refresh is running, or its budget lock needs checking",
    );
  });
  let requests = 0;
  try {
    let history = [];
    try {
      history = JSON.parse(await fs.readFile(budgetPath, "utf8"));
    } catch (e) {
      if (e.code !== "ENOENT")
        throw new Error(
          "Cannot read the API request budget; refusing to reset it",
        );
    }
    if (!Array.isArray(history) || !history.every(Number.isFinite))
      throw new Error("Invalid API request budget");
    history = history.filter((t) => t > Date.now() - 32 * 86400000);
    if (history.length + MAX_REQUESTS > ROLLING_BUDGET)
      throw new Error(
        "Local free-plan request budget is low; existing catalog preserved",
      );
    const api = async (endpoint, params = {}) => {
      const url = new URL(`https://api.movieofthenight.com/v4/${endpoint}`);
      Object.entries(params).forEach(([k, v]) =>
        url.searchParams.set(k, String(v)),
      );
      for (let attempt = 0; attempt < 3; attempt++) {
        if (++requests > MAX_REQUESTS)
          throw new Error(
            "Per-refresh request limit reached; existing catalog preserved",
          );
        history.push(Date.now());
        await fs.writeFile(`${budgetPath}.tmp`, JSON.stringify(history));
        await fs.rename(`${budgetPath}.tmp`, budgetPath);
        await wait(1100);
        let response;
        try {
          response = await fetchImpl(url, {
            headers: { "X-API-Key": apiKey },
            redirect: "error",
            signal: AbortSignal.timeout(20000),
          });
        } catch (error) {
          if (
            attempt === 2 ||
            !(error instanceof TypeError || error.name === "TimeoutError")
          )
            throw error;
          await wait(5000);
          continue;
        }
        if (response.ok) {
          // Other uses of the key are invisible to this machine's ledger.
          const granted = Number(response.headers?.get("x-quota-granted"));
          const used = Number(response.headers?.get("x-quota-used"));
          if (granted && used + MAX_REQUESTS - requests > granted)
            throw new Error("Not enough provider quota for a complete refresh");
          return response.json();
        }
        if (
          (response.status === 429 || response.status >= 500) &&
          attempt < 2
        ) {
          await wait(30000);
          continue;
        }
        throw new Error(
          `Streaming Availability API ${endpoint}: HTTP ${response.status}`,
        );
      }
    };
    const countries = await api("countries");
    const regions = [];
    for (const [key, country] of Object.entries(countries)) {
      const code = key.toUpperCase();
      if (!/^[A-Z]{2}$/.test(code)) throw new Error("Invalid country code");
      const providers = (country.services ?? [])
        .filter(
          (s) =>
            SERVICES.includes(s.id) && s.streamingOptionTypes?.subscription,
        )
        .map((s) => ({ id: s.id, name: s.name }));
      if (!providers.length) continue;
      const name =
        CORE_REGIONS[code] ??
        (code === "AE" ? "United Arab Emirates" : country.name);
      if (!name) throw new Error(`Missing country name for ${code}`);
      regions.push({ code, name, enabled: true, providers });
    }
    for (const code of Object.keys(CORE_REGIONS)) {
      if (
        regions.find((r) => r.code === code)?.providers.length !==
        SERVICES.length
      )
        throw new Error(
          `Required subscription services unavailable for ${code}`,
        );
    }
    regions.sort((a, b) => a.name.localeCompare(b.name, "en"));
    const planned =
      1 +
      regions.reduce(
        (n, r) => n + r.providers.length * (CORE_REGIONS[r.code] ? 4 : 1),
        0,
      );
    if (planned > MAX_REQUESTS)
      throw new Error("Regional coverage exceeds refresh budget");
    const movies = new Map();
    const discoveryLists = [];
    const year = new Date().getUTCFullYear();
    for (const region of regions) {
      const core = Boolean(CORE_REGIONS[region.code]);
      for (const provider of region.providers)
        for (const collection of core ? ["popular", "recent"] : ["popular"]) {
          const discovery = [];
          discoveryLists.push(discovery);
          let cursor;
          for (let page = 0; page < (core ? 2 : 1); page++) {
            const result = await api("shows/search/filters", {
              country: region.code.toLowerCase(),
              catalogs: `${provider.id}.subscription`,
              show_type: "movie",
              output_language: "en",
              order_by:
                collection === "popular" ? "popularity_1week" : "release_date",
              order_direction: "desc",
              ...(collection === "recent"
                ? { year_min: year - 1, year_max: year, rating_min: 50 }
                : {}),
              ...(cursor ? { cursor } : {}),
            });
            if (!Array.isArray(result.shows))
              throw new Error("Invalid streaming discovery response");
            for (const show of result.shows) {
              const movie = normalizeStreamingTitle(
                show,
                region.code,
                collection,
                region.providers.map((p) => p.id),
              );
              if (movie) {
                // For other countries, derive recent releases from the local popular picks.
                if (!core && movie.year >= year - 1 && movie.year <= year)
                  movie.collections[region.code].push("recent");
                movies.set(
                  movie.id,
                  mergeStreamingTitle(movies.get(movie.id), movie),
                );
                discovery.push(movie.id);
              }
            }
            if (!result.hasMore) break;
            if (
              typeof result.nextCursor !== "string" ||
              !result.nextCursor ||
              result.nextCursor === cursor
            )
              throw new Error("Invalid pagination cursor");
            cursor = result.nextCursor;
          }
        }
    }
    // Interleave discovery ranks so the room cap does not favor the first service.
    const orderedIds = new Set();
    for (
      let i = 0;
      i < Math.max(...discoveryLists.map((list) => list.length));
      i++
    )
      for (const list of discoveryLists) if (list[i]) orderedIds.add(list[i]);
    const generatedAt = new Date().toISOString();
    const catalogue = {
      schemaVersion: 2,
      provider: "movieofthenight",
      generatedAt,
      version: generatedAt,
      regions,
      movies: [...orderedIds].map((id) => movies.get(id)),
    };
    if (movies.size > 2000)
      throw new Error("Catalog exceeds the app’s film limit");
    validateCatalogue(catalogue);
    await fs.mkdir(path.dirname(path.resolve(output)), { recursive: true });
    await fs.writeFile(`${output}.tmp`, JSON.stringify(catalogue));
    await fs.rename(`${output}.tmp`, output);
    console.log(
      `Wrote ${catalogue.movies.length} films for ${regions.length} countries using ${requests} requests (${history.length}/${ROLLING_BUDGET} local rolling budget).`,
    );
    return catalogue;
  } finally {
    await lock.close();
    await fs.unlink(lockPath);
  }
}
