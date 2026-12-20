import MovieCard from "./MovieCard";
import { MovieSummary, VoteChoice } from "../types";

interface SwipeDeckProps {
  movie: MovieSummary | null;
  index: number;
  total: number;
  onVote: (choice: VoteChoice) => void;
}

function SwipeDeck({ movie, index, total, onVote }: SwipeDeckProps) {
  if (!movie) {
    return (
      <div className="movie-card movie-card--complete">
        <p>All titles reviewed. Wait for the session to wrap up!</p>
      </div>
    );
  }

  return (
    <MovieCard movie={movie} index={index} total={total} size="large">
      <div className="button-row movie-card__actions">
        <button className="primary" type="button" onClick={() => onVote("yes")}>
          👍 Yes
        </button>
        <button className="secondary" type="button" onClick={() => onVote("no")}>
          👎 No
        </button>
      </div>
    </MovieCard>
  );
}

export default SwipeDeck;
