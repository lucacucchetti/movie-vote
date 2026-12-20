import { MovieSummary } from "../types";

export function formatRuntime(minutes?: number | null): string | null {
  if (!minutes || minutes <= 0) {
    return null;
  }
  const hrs = Math.floor(minutes / 60);
  const mins = minutes % 60;
  if (hrs && mins) {
    return `${hrs}h ${mins}m`;
  }
  if (hrs) {
    return `${hrs}h`;
  }
  return `${mins}m`;
}

export function extractRuntime(movie: MovieSummary): string | null {
  const value = movie.runtimeMin ?? (movie as Record<string, number | undefined>).runtime;
  return formatRuntime(value ?? null);
}

export function extractGenres(movie: MovieSummary): string[] {
  const genres =
    (movie.genreNames as string[] | undefined) ??
    (movie.genres as string[] | undefined) ??
    (movie as Record<string, string[] | undefined>).genre_names;
  return Array.isArray(genres) ? genres : [];
}

export function extractSources(movie: MovieSummary): string[] {
  const available =
    (movie.availableOn as string[] | undefined) ??
    (movie.sources as string[] | undefined) ??
    (movie as Record<string, string[] | undefined>).discoveredOn;
  return Array.isArray(available) ? available : [];
}

export function extractUserRating(movie: MovieSummary): number | null {
  const value = movie.userRating ?? (movie as Record<string, number | undefined>).user_rating;
  return typeof value === "number" ? value : null;
}

export function extractCriticScore(movie: MovieSummary): number | null {
  const value = movie.criticScore ?? (movie as Record<string, number | undefined>).critic_score;
  return typeof value === "number" ? value : null;
}

export function formatScore(value: number | null, digits = 1): string | null {
  if (value == null || !Number.isFinite(value)) {
    return null;
  }
  const precision = digits;
  const rounded = Number(value.toFixed(precision));
  if (Number.isInteger(rounded)) {
    return String(rounded);
  }
  return rounded.toFixed(precision);
}
