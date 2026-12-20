import ParticipantList from "./ParticipantList";
import { Participant } from "../types";

interface GuestWaitingRoomProps {
  sessionCode: string;
  hostName: string;
  participants: Participant[];
  selfId: string;
  durationSeconds: number;
}

function GuestWaitingRoom({ sessionCode, hostName, participants, selfId, durationSeconds }: GuestWaitingRoomProps) {
  return (
    <section className="card">
      <h2>Waiting for host</h2>
      <p className="status">
        Connected to <strong>{hostName || "the host"}</strong>. The session will run for{" "}
        <strong>{durationSeconds}s</strong>.
      </p>
      <p className="status hint">
        Session code: <strong>{sessionCode}</strong>
      </p>
      <h3>Participants</h3>
      <ParticipantList participants={participants} selfId={selfId} />
      <p className="status hint">Hang tight—voting starts when the host begins the session.</p>
    </section>
  );
}

export default GuestWaitingRoom;
