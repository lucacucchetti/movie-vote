import { MovieSummary } from "../types";
export function getPosterUrl(movie: MovieSummary): string | null {
  return movie.posterUrl && /^https:\/\//.test(movie.posterUrl)
    ? movie.posterUrl
    : null;
}
