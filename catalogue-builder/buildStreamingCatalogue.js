import fs from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { setTimeout as delay } from "node:timers/promises";
import { validateCatalogue } from "./buildCatalogue.js";

const REGION_NAMES = {
  GB: "United Kingdom",
  AR: "Argentina",
  US: "United States",
};
const SERVICES = ["netflix", "prime", "disney", "apple"];
const BUDGET_PATH = fileURLToPath(
  new URL("../.private/movie-night-requests.json", import.meta.url),
);
const MAX_REQUESTS = 60;
const ROLLING_BUDGET = 600; // Reserve headroom within the free plan's 1,000 requests.

export function normalizeStreamingTitle(
  show,
  country,
  collection,
  services,
  now = Date.now(),
) {
  if (show?.showType !== "movie" || !show.id || !show.title || !show.overview)
    return null;
  const available = [
    ...new Set(
      (show.streamingOptions?.[country.toLowerCase()] ?? [])
        .filter(
          (o) =>
            o.type === "subscription" &&
            services.includes(o.service?.id) &&
            (!o.expiresOn || o.expiresOn * 1000 > now),
        )
        .map((o) => o.service.id),
    ),
  ];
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
    collections: { [country]: [collection] },
  };
}

export function mergeStreamingTitle(existing, incoming) {
  if (!existing) return incoming;
  for (const [region, providers] of Object.entries(incoming.availability)) {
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
        const response = await fetchImpl(url, {
          headers: { "X-API-Key": apiKey },
          signal: AbortSignal.timeout(20000),
        });
        if (response.ok) return response.json();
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
    const regions = Object.entries(REGION_NAMES).map(([code, name]) => {
      const country = countries[code.toLowerCase()];
      const providers = (country?.services ?? [])
        .filter(
          (s) =>
            SERVICES.includes(s.id) && s.streamingOptionTypes?.subscription,
        )
        .map((s) => ({ id: s.id, name: s.name }));
      if (providers.length !== SERVICES.length)
        throw new Error(
          `Required subscription services unavailable for ${code}`,
        );
      return { code, name, enabled: true, providers };
    });
    const movies = new Map();
    const discoveryLists = [];
    const year = new Date().getUTCFullYear();
    for (const region of regions)
      for (const provider of region.providers)
        for (const collection of ["popular", "recent"]) {
          const discovery = [];
          discoveryLists.push(discovery);
          let cursor;
          for (let page = 0; page < 2; page++) {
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
    validateCatalogue(catalogue);
    await fs.mkdir(path.dirname(path.resolve(output)), { recursive: true });
    await fs.writeFile(`${output}.tmp`, JSON.stringify(catalogue));
    await fs.rename(`${output}.tmp`, output);
    console.log(
      `Wrote ${catalogue.movies.length} films for GB, AR and US using ${requests} requests (${history.length}/${ROLLING_BUDGET} local rolling budget).`,
    );
    return catalogue;
  } finally {
    await lock.close();
    await fs.unlink(lockPath);
  }
}
