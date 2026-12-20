import ParticipantList from "./ParticipantList";
import MovieCard from "./MovieCard";
import { Participant, VoteSummary } from "../types";
import { formatDuration } from "../utils/format";

interface SessionSummaryProps {
  hostName: string;
  sessionCode: string;
  participants: Participant[];
  selfId: string;
  scoreboard: VoteSummary[];
  durationSeconds: number;
  sessionStartedAt: number | null;
  sessionEndedAt: number | null;
  onRestart: () => void;
}

function SessionSummary({
  hostName,
  sessionCode,
  participants,
  selfId,
  scoreboard,
  durationSeconds,
  sessionStartedAt,
  sessionEndedAt,
  onRestart,
}: SessionSummaryProps) {
  const elapsedSeconds =
    sessionStartedAt && sessionEndedAt ? Math.max(0, Math.round((sessionEndedAt - sessionStartedAt) / 1000)) : durationSeconds;

  const participantCount = participants.length;

  return (
    <section className="card">
      <h2>Session complete</h2>
      <p className="status">
        Hosted by <strong>{hostName || "Host"}</strong> — code <strong>{sessionCode || "—"}</strong>
      </p>
      <p className="status">
        Session length: <strong>{formatDuration(elapsedSeconds)}</strong>
      </p>

      <section>
        <h3>Participants</h3>
        <ParticipantList participants={participants} selfId={selfId} />
      </section>

      <section className="scoreboard scoreboard--summary">
        <h3>Results</h3>
        {scoreboard.length === 0 ? (
          <p className="status hint">No votes were recorded.</p>
        ) : (
          <ul className="scoreboard__list">
            {scoreboard.map((entry) => {
              const yesNames = entry.yesVoters.join(", ");

              return (
                <li key={entry.movie.id ?? entry.movie.title} className="scoreboard__item">
                  <MovieCard movie={entry.movie} size="medium" showOverview={false}>
                    <div className="scoreboard__votes scoreboard__votes--summary">
                      <span className="scoreboard__yes">{entry.yes} yes</span>
                      <span className="scoreboard__no">{entry.no} no</span>
                    </div>
                    {entry.unanimous && participantCount > 0 && (
                      <p className="scoreboard__badge">
                        <span className="badge badge-positive">Everyone said yes</span>
                      </p>
                    )}
                    {yesNames && (
                      <p className="scoreboard__names">
                        Yes votes: <strong>{yesNames}</strong>
                      </p>
                    )}
                  </MovieCard>
                </li>
              );
            })}
          </ul>
        )}
      </section>

      <div className="button-row">
        <button className="primary" type="button" onClick={onRestart}>
          Back to start
        </button>
      </div>
    </section>
  );
}

export default SessionSummary;
