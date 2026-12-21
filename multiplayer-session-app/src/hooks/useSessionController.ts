import { useEffect, useState } from "react";
import manager from "../services/session/SessionManager";
export function useSessionController() {
  const [state, setState] = useState(manager.getState);
  const [alert, setAlert] = useState(manager.getAlert);
  useEffect(
    () =>
      manager.subscribe((e) =>
        e.type === "state" ? setState(e.state) : setAlert(e.message),
      ),
    [],
  );
  return {
    state,
    alert,
    actions: {
      hostCreateLobby: manager.hostCreateLobby,
      guestJoin: manager.guestJoin,
      beginSession: manager.hostBeginSession,
      endSession: manager.hostEndSession,
      submitVote: manager.submitVote,
      reset: manager.reset,
      watchOpened: manager.watchOpened,
      recordExit: manager.recordExit,
    },
  };
}
