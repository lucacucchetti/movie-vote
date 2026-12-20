import { Participant } from "../types";

interface ParticipantListProps {
  participants: Participant[];
  selfId: string;
}

function ParticipantList({ participants, selfId }: ParticipantListProps) {
  return (
    <ul className="participants">
      {participants.map((participant) => {
        const isSelf = participant.id === selfId;
        const roleLabel = participant.role === "host" ? "Host" : "Guest";
        const badgeLabel = isSelf ? `You • ${roleLabel}` : roleLabel;

        return (
          <li key={participant.id}>
            <span>
              {participant.name}
              {!participant.connected
                ? " · disconnected"
                : !participant.ready
                  ? " · joining…"
                  : participant.done
                    ? " · finished"
                    : ""}
            </span>
            <span className="badge">{badgeLabel}</span>
          </li>
        );
      })}
    </ul>
  );
}

export default ParticipantList;
