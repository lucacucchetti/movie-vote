import { useEffect, useState } from "react";
import SwipeDeck from "./SwipeDeck";
import ParticipantList from "./ParticipantList";
import { MovieSummary, Participant, VoteChoice } from "../types";
import { formatDuration } from "../utils/format";

interface GuestActiveSessionProps {
  hostName: string;
  participants: Participant[];
  selfId: string;
  catalogue: MovieSummary[];
  remainingSeconds: number;
  totalSeconds: number;
  sessionStartedAt: number | null;
  onVote: (choice: VoteChoice, movie: MovieSummary) => void;
}

function GuestActiveSession({
  hostName,
  participants,
  selfId,
  catalogue,
  remainingSeconds,
  totalSeconds,
  sessionStartedAt,
  onVote,
}: GuestActiveSessionProps) {
  const [currentIndex, setCurrentIndex] = useState(0);

  useEffect(() => {
    setCurrentIndex(0);
  }, [sessionStartedAt]);

  const currentMovie = catalogue[currentIndex] ?? null;
  const totalTitles = catalogue.length;

  const handleVote = (choice: VoteChoice) => {
    if (!currentMovie) return;
    onVote(choice, currentMovie);
    setCurrentIndex((value) => Math.min(value + 1, totalTitles));
  };

  return (
    <section className="card">
      <h2>Session in progress</h2>
      <p className="status">
        Hosted by <strong>{hostName || "Host"}</strong>
      </p>
      <p className="status">
        Time remaining: <strong>{formatDuration(remainingSeconds)}</strong> (of {formatDuration(totalSeconds)})
      </p>
      <p className="status hint">Swipe through the catalogue and vote. The host will share the results when time is up.</p>

      <SwipeDeck movie={currentMovie} index={currentIndex} total={totalTitles} onVote={handleVote} />

      <section>
        <h3>Participants</h3>
        <ParticipantList participants={participants} selfId={selfId} />
      </section>
    </section>
  );
}

export default GuestActiveSession;
