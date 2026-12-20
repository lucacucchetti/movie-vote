import ParticipantList from "./ParticipantList";
import { Participant } from "../types";

interface HostWaitingRoomProps {
  sessionCode: string;
  participants: Participant[];
  selfId: string;
  durationSeconds: number;
  onCopyCode: () => Promise<void>;
  onStartSession: () => void;
  onCancel: () => void;
}

function HostWaitingRoom({
  sessionCode,
  participants,
  selfId,
  durationSeconds,
  onCopyCode,
  onStartSession,
  onCancel,
}: HostWaitingRoomProps) {
  return (
    <section className="card">
      <h2>Waiting room</h2>
      <p className="status">
        Session code: <strong>{sessionCode}</strong>
        <button id="copy-code" type="button" onClick={onCopyCode}>
          Copy
        </button>
      </p>
      <p className="status hint">
        Share the code (or URL) with guests. Once you start, the session is locked. Session length:{" "}
        <strong>{durationSeconds}s</strong>
      </p>
      <h3>Participants</h3>
      <ParticipantList participants={participants} selfId={selfId} />
      <div className="button-row">
        <button className="primary" type="button" onClick={onStartSession}>
          Start session
        </button>
        <button className="secondary" type="button" onClick={onCancel}>
          Back to start
        </button>
      </div>
    </section>
  );
}

export default HostWaitingRoom;
