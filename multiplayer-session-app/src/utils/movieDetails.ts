import { MovieSummary } from "../types";
export function formatRuntime(minutes?: number | null): string | null {
  if (!minutes || minutes <= 0) return null;
  const hrs = Math.floor(minutes / 60),
    mins = minutes % 60;
  return [hrs ? `${hrs}h` : "", mins ? `${mins}m` : ""]
    .filter(Boolean)
    .join(" ");
}
export const extractRuntime = (m: MovieSummary) => formatRuntime(m.runtimeMin);
export const extractGenres = (m: MovieSummary) => m.genreNames ?? [];
export const extractSources = (m: MovieSummary) => m.availableOn ?? [];
export const extractUserRating = (m: MovieSummary) => m.userRating ?? null;
export const extractCriticScore = (m: MovieSummary) => m.criticScore ?? null;
export function formatScore(value: number | null, digits = 1) {
  return value == null || !Number.isFinite(value)
    ? null
    : String(Number(value.toFixed(digits)));
}
