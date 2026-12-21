import "dotenv/config";
import fs from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { setTimeout as delay } from "node:timers/promises";

const REGION_NAMES = {
  GB: "United Kingdom",
  AR: "Argentina",
  US: "United States",
};
const PROVIDERS = [
  { id: "203", name: "Netflix" },
  { id: "26", name: "Prime Video" },
  { id: "372", name: "Disney+" },
  { id: "371", name: "Apple TV+" },
];
export function normalizeTitle(d, regions, discovered) {
  const availability = {},
    collections = {};
  for (const region of regions) {
    availability[region] = [
      ...new Set(
        (d.sources ?? [])
          .filter(
            (s) =>
              s.region === region &&
              s.type === "sub" &&
              PROVIDERS.some((p) => p.id === String(s.source_id)),
          )
          .map((s) => String(s.source_id)),
      ),
    ];
    collections[region] = [...(discovered[region] ?? [])];
  }
  return {
    id: String(d.id),
    title: d.title,
    year: d.year ?? null,
    runtimeMin: d.runtime_minutes ?? null,
    overview: d.plot_overview ?? d.plot ?? "",
    posterUrl: d.poster ?? null,
    genreNames: (d.genre_names ?? []).filter((g) => typeof g === "string"),
    userRating: d.user_rating ?? null,
    criticScore: d.critic_score ?? null,
    imdbId: d.imdb_id ?? null,
    tmdbId: d.tmdb_id ?? null,
    availability,
    collections,
  };
}
export function validateCatalogue(catalogue) {
  if (catalogue.schemaVersion !== 2 || !catalogue.movies.length)
    throw new Error("Empty or invalid catalogue");
  const ids = new Set();
  for (const m of catalogue.movies) {
    if (
      !m.id ||
      !m.title ||
      !m.overview ||
      !m.posterUrl?.startsWith("https://") ||
      ids.has(m.id)
    )
      throw new Error("Invalid or duplicate movie in catalogue");
    ids.add(m.id);
  }
  for (const region of catalogue.regions.filter((r) => r.enabled)) {
    const titles = catalogue.movies.filter(
      (m) => m.availability[region.code]?.length,
    );
    // Some markets have only one supported subscription and one page of 20 films.
    const minimum =
      catalogue.provider === "movieofthenight"
        ? Math.min(30, region.providers.length * 10)
        : 30;
    if (titles.length < minimum)
      throw new Error(
        `Not enough verified movies for ${region.code}: ${titles.length}`,
      );
    for (const p of region.providers) {
      if (
        titles.filter((m) => m.availability[region.code].includes(p.id))
          .length < 3
      )
        throw new Error(
          `Not enough verified titles for ${region.code}/${p.name}`,
        );
    }
  }
}
export async function buildCatalogue({
  apiKey,
  output,
  requestedRegions = ["GB", "AR", "US"],
  maxTitles = 160,
}) {
  if (!apiKey) throw new Error("WATCHMODE_API_KEY is required");
  let estimatedCredits = 0;
  const api = async (endpoint, params = {}, credits = 1) => {
    estimatedCredits += credits;
    if (estimatedCredits > 400)
      throw new Error("Per-refresh credit limit reached");
    const url = new URL(`https://api.watchmode.com/v1/${endpoint}/`);
    Object.entries(params).forEach(([k, v]) =>
      url.searchParams.set(k, String(v)),
    );
    // Never include the key in URLs, exceptions or logs. No paid upgrades or billing calls.
    for (let attempt = 0; attempt < 4; attempt++) {
      await delay(1100); // Stay below the free plan's per-minute limit.
      const response = await fetch(url, {
        headers: { "X-API-Key": apiKey },
        signal: AbortSignal.timeout(20000),
      });
      if (response.ok) return response.json();
      if ((response.status === 429 || response.status >= 500) && attempt < 3) {
        await delay(
          Math.min(
            60000,
            Math.max(
              15000,
              Number(response.headers.get("retry-after") || 30) * 1000,
            ),
          ),
        );
        continue;
      }
      throw new Error(`Watchmode ${endpoint}: HTTP ${response.status}`);
    }
  };
  const status = await api("status");
  if (
    !Number.isFinite(status.quota) ||
    !Number.isFinite(status.quotaUsed) ||
    status.quota - status.quotaUsed < 400
  ) {
    throw new Error(
      "Not enough free quota for a complete refresh; existing catalogue left unchanged",
    );
  }
  const allowed = await api("regions");
  const regions = requestedRegions.map((code) => ({
    code,
    name: REGION_NAMES[code] ?? code,
    enabled: allowed.some((r) => r.country === code && r.plan_enabled),
    providers: PROVIDERS,
  }));
  const enabled = regions.filter((r) => r.enabled).map((r) => r.code);
  if (!enabled.includes("GB"))
    throw new Error(
      "UK data is unavailable on this key; keeping the current catalogue",
    );
  console.log(
    `Enabled regions: ${enabled.join(", ")}. Unavailable: ${
      regions
        .filter((r) => !r.enabled)
        .map((r) => r.code)
        .join(", ") || "none"
    }.`,
  );
  const now = new Date(),
    cutoff = new Date(now);
  cutoff.setUTCFullYear(now.getUTCFullYear() - 2);
  const lists = [],
    discovered = new Map();
  for (const region of enabled)
    for (const provider of PROVIDERS)
      for (const collection of ["popular", "recent"]) {
        const result = await api("list-titles", {
          source_ids: provider.id,
          source_types: "sub",
          types: "movie",
          regions: region,
          sort_by:
            collection === "popular" ? "popularity_desc" : "release_date_desc",
          limit: collection === "popular" ? 30 : 15,
          ...(collection === "recent"
            ? {
                release_date_start: cutoff.toISOString().slice(0, 10),
                release_date_end: now.toISOString().slice(0, 10),
                user_rating_low: 5,
              }
            : {}),
        });
        if (!Array.isArray(result.titles))
          throw new Error("Invalid title discovery response");
        lists.push(result.titles.map((t) => String(t.id)));
        for (const t of result.titles) {
          const entry = discovered.get(String(t.id)) ?? {};
          entry[region] ??= new Set();
          entry[region].add(collection);
          discovered.set(String(t.id), entry);
        }
      }
  // Round-robin across services, countries and collections instead of exhausting one service first.
  const selected = new Set();
  for (
    let i = 0;
    i < Math.max(...lists.map((l) => l.length)) && selected.size < maxTitles;
    i++
  ) {
    for (const list of lists) {
      if (list[i] && selected.size < maxTitles) selected.add(list[i]);
    }
  }
  const movies = [];
  for (const id of selected) {
    const d = await api(
      `title/${id}/details`,
      { append_to_response: "sources", regions: enabled.join(",") },
      2,
    );
    const movie = normalizeTitle(d, enabled, discovered.get(id));
    if (
      movie.title &&
      movie.overview &&
      movie.posterUrl?.startsWith("https://") &&
      Object.values(movie.availability).some((v) => v.length)
    )
      movies.push(movie);
  }
  const generatedAt = new Date().toISOString();
  const catalogue = {
    schemaVersion: 2,
    provider: "watchmode",
    generatedAt,
    version: generatedAt,
    regions,
    movies,
  };
  validateCatalogue(catalogue);
  await fs.mkdir(path.dirname(path.resolve(output)), { recursive: true });
  const temporary = `${output}.tmp`;
  await fs.writeFile(temporary, JSON.stringify(catalogue));
  await fs.rename(temporary, output);
  console.log(
    `Wrote ${movies.length} films. Estimated credits: ${estimatedCredits}.`,
  );
}
if (
  process.argv[1] &&
  path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)
) {
  const outputIndex = process.argv.indexOf("--output");
  const output =
    outputIndex >= 0 ? process.argv[outputIndex + 1] : "catalogue.json";
  if (!output) throw new Error("Missing --output path");
  const provider = process.env.CATALOGUE_PROVIDER ?? "watchmode";
  const build = async () => {
    if (provider === "watchmode")
      return buildCatalogue({ apiKey: process.env.WATCHMODE_API_KEY, output });
    if (provider === "movieofthenight") {
      const { buildStreamingCatalogue } = await import(
        "./buildStreamingCatalogue.js"
      );
      return buildStreamingCatalogue({
        apiKey: process.env.STREAMING_AVAILABILITY_API_KEY,
        output,
      });
    }
    throw new Error("Unknown CATALOGUE_PROVIDER");
  };
  build().catch((e) => {
    console.error(e.message);
    process.exitCode = 1;
  });
}
