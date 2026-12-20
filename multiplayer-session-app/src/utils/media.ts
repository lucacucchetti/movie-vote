import { MovieSummary } from "../types";

const POSTER_CANDIDATE_KEYS = [
  "posterUrl",
  "poster",
  "poster_url",
  "image",
  "backdropUrl",
  "backdrop",
] as const;

export function getPosterUrl(movie: MovieSummary): string | null {
  for (const key of POSTER_CANDIDATE_KEYS) {
    const value = (movie as Record<string, unknown>)[key];
    if (typeof value === "string" && value.trim().length > 0) {
      return value.trim();
    }
  }
  return null;
}
