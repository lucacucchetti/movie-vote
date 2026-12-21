import { trackOnce } from "../services/analytics";
import { PropsWithChildren, useState } from "react";
import { MovieSummary } from "../types";
import {
  extractCriticScore,
  extractGenres,
  extractRuntime,
  extractSources,
  extractUserRating,
  formatScore,
} from "../utils/movieDetails";
import { getPosterUrl } from "../utils/media";

export type MovieCardSize = "large" | "medium" | "small";

interface MovieCardProps {
  movie: MovieSummary;
  index?: number;
  total?: number;
  size?: MovieCardSize;
  showOverview?: boolean;
}

function MovieCard({
  movie,
  index,
  total,
  size = "large",
  showOverview = true,
  children,
}: PropsWithChildren<MovieCardProps>) {
  const posterUrl = getPosterUrl(movie);
  const [failedPoster, setFailedPoster] = useState<string | null>(null);
  const runtime = extractRuntime(movie);
  const genres = extractGenres(movie);
  const sources = extractSources(movie);
  const audienceScore = formatScore(extractUserRating(movie));
  const criticScore = formatScore(extractCriticScore(movie), 0);

  const sizeClass =
    size === "small"
      ? "movie-card--small"
      : size === "medium"
        ? "movie-card--medium"
        : "movie-card--large";

  return (
    <div className={`movie-card ${sizeClass}`}>
      <div className="movie-card__media">
        {posterUrl && posterUrl !== failedPoster ? (
          <img
            className="movie-card__poster"
            src={posterUrl}
            alt={movie.title}
            loading="lazy"
            referrerPolicy="no-referrer"
            onError={() => {
              setFailedPoster(posterUrl);
              trackOnce("poster-error");
            }}
          />
        ) : (
          <div
            className="movie-card__poster movie-card__poster--fallback"
            aria-hidden="true"
          >
            {movie.title.slice(0, 1).toUpperCase()}
          </div>
        )}
        {typeof index === "number" && typeof total === "number" && (
          <span className="movie-card__progress">
            {index + 1} / {total}
          </span>
        )}
      </div>

      <div className="movie-card__meta">
        <h3>{movie.title}</h3>
        <p className="movie-card__details">
          {[movie.year, runtime].filter(Boolean).join(" • ")}
        </p>
        {genres.length > 0 && (
          <p className="movie-card__genres">{genres.join(", ")}</p>
        )}
        {(audienceScore || criticScore) && (
          <p className="movie-card__ratings">
            {audienceScore ? `Audience: ${audienceScore}/10` : null}
            {audienceScore && criticScore ? " • " : null}
            {criticScore ? `Critics: ${criticScore}%` : null}
          </p>
        )}
        {showOverview && movie.overview && (
          <p className="movie-card__overview">{movie.overview}</p>
        )}
        {sources.length > 0 && (
          <p className="movie-card__sources">
            Available on: <strong>{sources.join(", ")}</strong>
          </p>
        )}

        {children && <div className="movie-card__footer">{children}</div>}
      </div>
    </div>
  );
}

export default MovieCard;
