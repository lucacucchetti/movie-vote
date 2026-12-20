import { useEffect, useState } from "react";
import SwipeDeck from "./SwipeDeck";
import ParticipantList from "./ParticipantList";
import { MovieSummary, Participant, VoteChoice } from "../types";
import { formatDuration } from "../utils/format";

interface HostActiveSessionProps {
  sessionCode: string;
  hostName: string;
  participants: Participant[];
  selfId: string;
  catalogue: MovieSummary[];
  remainingSeconds: number;
  totalSeconds: number;
  sessionStartedAt: number | null;
  onVote: (choice: VoteChoice, movie: MovieSummary) => void;
  onEndSession: () => void;
}

function HostActiveSession({
  sessionCode,
  hostName,
  participants,
  selfId,
  catalogue,
  remainingSeconds,
  totalSeconds,
  sessionStartedAt,
  onVote,
  onEndSession,
}: HostActiveSessionProps) {
  const [currentIndex, setCurrentIndex] = useState(0);

  useEffect(() => {
    setCurrentIndex(0);
  }, [sessionCode, sessionStartedAt]);

  const totalTitles = catalogue.length;
  const currentMovie = catalogue[currentIndex] ?? null;

  const handleVote = (choice: VoteChoice) => {
    if (!currentMovie) return;
    onVote(choice, currentMovie);
    setCurrentIndex((value) => Math.min(value + 1, totalTitles));
  };

  return (
    <section className="card">
      <h2>Session in progress</h2>
      <p className="status">
        Hosting as <strong>{hostName}</strong> — code <strong>{sessionCode}</strong>
      </p>
      <p className="status">
        Time remaining: <strong>{formatDuration(remainingSeconds)}</strong> (of {formatDuration(totalSeconds)})
      </p>
      <div className="button-row">
        <button className="danger" type="button" onClick={onEndSession}>
          End session now
        </button>
      </div>

      <SwipeDeck movie={currentMovie} index={currentIndex} total={totalTitles} onVote={handleVote} />

      <section>
        <h3>Participants</h3>
        <ParticipantList participants={participants} selfId={selfId} />
      </section>
    </section>
  );
}

export default HostActiveSession;
