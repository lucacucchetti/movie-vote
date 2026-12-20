import { useEffect, useMemo, useState } from "react";
import "./styles.css";
import SetupScreen from "./components/SetupScreen";
import HostWaitingRoom from "./components/HostWaitingRoom";
import GuestWaitingRoom from "./components/GuestWaitingRoom";
import HostActiveSession from "./components/HostActiveSession";
import GuestActiveSession from "./components/GuestActiveSession";
import SessionSummary from "./components/SessionSummary";
import { useSessionController } from "./hooks/useSessionController";
import { MovieSummary, VoteChoice } from "./types";

function App() {
  const {
    state: {
      role,
      phase,
      sessionCode,
      durationSeconds,
      participants,
      hostName,
      selfId,
      sessionStartedAt,
      sessionEndsAt,
      sessionEndedAt,
      scoreboard,
      catalogue,
    },
    alert,
    actions,
  } = useSessionController();

  const [clock, setClock] = useState(() => Date.now());

  useEffect(() => {
    if (!sessionEndsAt || phase !== "active") {
      return undefined;
    }
    setClock(Date.now());
    const intervalId = window.setInterval(() => {
      setClock(Date.now());
    }, 1000);
    return () => window.clearInterval(intervalId);
  }, [sessionEndsAt, phase]);

  const remainingSeconds = useMemo(() => {
    if (!sessionEndsAt || phase !== "active") {
      return 0;
    }
    return Math.max(0, Math.ceil((sessionEndsAt - clock) / 1000));
  }, [sessionEndsAt, phase, clock]);

  const handleVote = (choice: VoteChoice, movie: MovieSummary) => {
    actions.submitVote(movie, choice);
  };

  const handleCopyCode = async () => {
    if (!sessionCode) {
      return;
    }
    try {
      await navigator.clipboard.writeText(sessionCode);
    } catch (error) {
      console.error("Clipboard error:", error);
    }
  };

  return (
    <main className="container">
      <header className="hero">
        <h1>What to watch?</h1>
        <p className="tagline">Host a quick multiplayer session and agree on a movie together.</p>
      </header>

      {alert && (
        <section id="alerts" className="card">
          <p>{alert}</p>
        </section>
      )}

      {phase === "setup" && (
        <SetupScreen
          defaultDurationSeconds={durationSeconds}
          disabled={role !== null && phase !== "setup"}
          onHostStart={actions.hostCreateLobby}
          onJoinSession={actions.guestJoin}
        />
      )}

      {role === "host" && phase === "lobby" && (
        <HostWaitingRoom
          sessionCode={sessionCode}
          participants={participants}
          selfId={selfId}
          durationSeconds={durationSeconds}
          onCopyCode={handleCopyCode}
          onStartSession={actions.beginSession}
          onCancel={() => actions.reset()}
        />
      )}

      {role === "guest" && phase === "lobby" && (
        <GuestWaitingRoom
          sessionCode={sessionCode}
          hostName={hostName}
          participants={participants}
          selfId={selfId}
          durationSeconds={durationSeconds}
        />
      )}

      {role === "host" && phase === "active" && (
        <HostActiveSession
          sessionCode={sessionCode}
          hostName={hostName}
          participants={participants}
          selfId={selfId}
          catalogue={catalogue}
          remainingSeconds={remainingSeconds}
          totalSeconds={durationSeconds}
          sessionStartedAt={sessionStartedAt}
          onVote={handleVote}
          onEndSession={actions.endSession}
        />
      )}

      {role === "guest" && phase === "active" && (
        <GuestActiveSession
          hostName={hostName}
          participants={participants}
          selfId={selfId}
          catalogue={catalogue}
          remainingSeconds={remainingSeconds}
          totalSeconds={durationSeconds}
          sessionStartedAt={sessionStartedAt}
          onVote={handleVote}
        />
      )}

      {phase === "ended" && role && (
        <SessionSummary
          hostName={hostName}
          sessionCode={sessionCode}
          participants={participants}
          selfId={selfId}
          scoreboard={scoreboard}
          durationSeconds={durationSeconds}
          sessionStartedAt={sessionStartedAt}
          sessionEndedAt={sessionEndedAt}
          onRestart={() => actions.reset()}
        />
      )}

      <footer className="footer">
        <p className="footer__text">
          Data courtesy of <a href="https://www.watchmode.com" target="_blank" rel="noreferrer">Watchmode</a>.
        </p>
      </footer>
    </main>
  );
}

export default App;
