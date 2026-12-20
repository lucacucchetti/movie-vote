import { useEffect, useMemo, useState } from "react";
import sessionManager from "../services/session/SessionManager";
import { MovieSummary, SessionState, VoteChoice } from "../types";

interface SessionActions {
  hostCreateLobby: (name: string, durationSeconds: number) => Promise<void>;
  guestJoin: (name: string, code: string) => Promise<void>;
  beginSession: () => void;
  endSession: () => void;
  submitVote: (movie: MovieSummary, choice: VoteChoice) => void;
  reset: (message?: string) => void;
}

export function useSessionController(): {
  state: SessionState;
  alert: string | null;
  actions: SessionActions;
} {
  const manager = sessionManager;
  const [state, setState] = useState<SessionState>(() => manager.getState());
  const [alert, setAlert] = useState<string | null>(() => manager.getAlert());

  useEffect(() => {
    return manager.subscribe((event) => {
      if (event.type === "state") {
        setState(event.state);
      } else if (event.type === "alert") {
        setAlert(event.message);
      }
    });
  }, [manager]);

  const actions = useMemo<SessionActions>(
    () => ({
      hostCreateLobby: manager.hostCreateLobby,
      guestJoin: manager.guestJoin,
      beginSession: manager.hostBeginSession,
      endSession: manager.hostEndSession,
      submitVote: manager.submitVote,
      reset: manager.reset,
    }),
    [manager],
  );

  return { state, alert, actions };
}
