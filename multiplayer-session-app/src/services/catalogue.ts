import { Catalogue, MovieSummary, RoomOptions } from "../types";
const text = (v: unknown, max = 300): v is string =>
  typeof v === "string" && v.length > 0 && v.length <= max;
const strings = (v: unknown, max = 300): v is string[] =>
  Array.isArray(v) && v.length <= 100 && v.every((x) => text(x, max));
const record = (v: unknown): v is Record<string, unknown> =>
  !!v && typeof v === "object" && !Array.isArray(v);
export function isRoomOptions(v: unknown): v is RoomOptions {
  return (
    record(v) &&
    text(v.region, 2) &&
    strings(v.providers, 80) &&
    ["popular", "recent"].includes(String(v.collection))
  );
}
export function isMovie(value: unknown): value is MovieSummary {
  if (!record(value)) return false;
  const m = value;
  return (
    text(m.id, 80) &&
    text(m.title) &&
    (m.overview == null ||
      (typeof m.overview === "string" && m.overview.length <= 10000)) &&
    (m.posterUrl == null ||
      (text(m.posterUrl, 4000) && /^https:\/\//.test(m.posterUrl))) &&
    ["year", "runtimeMin", "userRating", "criticScore"].every(
      (k) =>
        m[k] == null || (typeof m[k] === "number" && Number.isFinite(m[k])),
    ) &&
    (m.genreNames == null || strings(m.genreNames)) &&
    (m.availableOn == null || strings(m.availableOn)) &&
    record(m.availability) &&
    Object.values(m.availability).every((v) => strings(v, 80)) &&
    record(m.collections) &&
    Object.values(m.collections).every(
      (v) =>
        Array.isArray(v) && v.every((c) => c === "popular" || c === "recent"),
    )
  );
}
export function parseCatalogue(raw: unknown): Catalogue {
  const c = raw as Catalogue;
  if (
    !c ||
    c.schemaVersion !== 2 ||
    !Array.isArray(c.movies) ||
    !c.movies.every(isMovie) ||
    c.movies.length > 2000 ||
    new Set(c.movies.map((m) => m.id)).size !== c.movies.length ||
    !Array.isArray(c.regions) ||
    !c.regions.length ||
    !c.regions.every(
      (r) =>
        record(r) &&
        text(r.code, 2) &&
        text(r.name) &&
        typeof r.enabled === "boolean" &&
        Array.isArray(r.providers) &&
        r.providers.every((p) => record(p) && text(p.id, 80) && text(p.name)),
    ) ||
    !text(c.version) ||
    typeof c.generatedAt !== "string" ||
    !Number.isFinite(Date.parse(c.generatedAt)) ||
    Date.parse(c.generatedAt) > Date.now() + 86400000
  ) {
    throw new Error(
      "The movie list could not be read. Please try again shortly.",
    );
  }
  if (Date.now() - Date.parse(c.generatedAt) > 30 * 86400000) {
    throw new Error("The movie list needs a refresh. Please check back soon.");
  }
  return c;
}
export async function loadCatalogue(): Promise<Catalogue> {
  const res = await fetch("./catalogue.json", {
    cache: "no-store",
    signal: AbortSignal.timeout(15000),
  });
  if (!res.ok)
    throw new Error(
      "The movie list is temporarily unavailable. Please try again.",
    );
  return parseCatalogue(await res.json());
}
export function selectMovies(
  catalogue: Catalogue,
  options: RoomOptions,
): MovieSummary[] {
  const region = catalogue.regions.find(
    (r) => r.code === options.region && r.enabled,
  );
  if (!region || !options.providers.length) return [];
  const names = new Map(region.providers.map((p) => [p.id, p.name]));
  return catalogue.movies
    .filter(
      (m) =>
        m.collections[options.region]?.includes(options.collection) &&
        m.availability[options.region]?.some((id) =>
          options.providers.includes(id),
        ),
    )
    .slice(0, 50)
    .map((m) => ({
      ...m,
      availableOn: m.availability[options.region]
        .filter((id) => options.providers.includes(id))
        .map((id) => names.get(id) ?? id),
    }));
}
export function shuffleDeck(movies: MovieSummary[]): MovieSummary[] {
  const deck = [...movies];
  for (let i = deck.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [deck[i], deck[j]] = [deck[j], deck[i]];
  }
  return deck;
}
