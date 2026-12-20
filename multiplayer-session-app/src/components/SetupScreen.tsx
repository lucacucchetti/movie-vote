import { FormEvent, useEffect, useState } from "react";

interface SetupScreenProps {
  defaultDurationSeconds: number;
  disabled?: boolean;
  onHostStart: (name: string, durationSeconds: number) => void;
  onJoinSession: (name: string, code: string) => void;
}

function SetupScreen({ defaultDurationSeconds, disabled = false, onHostStart, onJoinSession }: SetupScreenProps) {
  const [hostName, setHostName] = useState("");
  const [hostDuration, setHostDuration] = useState(defaultDurationSeconds);
  const [guestName, setGuestName] = useState("");
  const [joinCode, setJoinCode] = useState("");

  useEffect(() => {
    setHostDuration(defaultDurationSeconds);
  }, [defaultDurationSeconds]);

  const handleHostSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (disabled) return;
    const trimmedName = hostName.trim();
    if (!trimmedName) {
      return;
    }
    onHostStart(trimmedName, hostDuration);
  };

  const handleGuestSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (disabled) return;
    const trimmedName = guestName.trim();
    const trimmedCode = joinCode.trim();
    if (!trimmedName || !trimmedCode) {
      return;
    }
    onJoinSession(trimmedName, trimmedCode);
  };

  return (
    <section className="card">
      <h2>Get Started</h2>
      <div className="forms">
        <form className="form" onSubmit={handleHostSubmit}>
          <h3>Host a session</h3>
          <label className="field">
            <span>Your name</span>
            <input
              id="host-name"
              type="text"
              name="hostName"
              autoComplete="off"
              placeholder="..."
              value={hostName}
              onChange={(event) => setHostName(event.target.value)}
              required
              disabled={disabled}
            />
          </label>
          <label className="field">
            <span>Session length (seconds)</span>
            <input
              id="host-duration"
              type="number"
              min={10}
              max={600}
              step={10}
              value={hostDuration}
              onChange={(event) => setHostDuration(Number(event.target.value))}
              required
              disabled={disabled}
            />
          </label>
          <button className="primary" type="submit" disabled={disabled}>
            Open waiting room
          </button>
        </form>

        <form className="form" onSubmit={handleGuestSubmit}>
          <h3>Join a session</h3>
          <label className="field">
            <span>Your name</span>
            <input
              id="guest-name"
              type="text"
              name="guestName"
              autoComplete="off"
              placeholder="..."
              value={guestName}
              onChange={(event) => setGuestName(event.target.value)}
              required
              disabled={disabled}
            />
          </label>
          <label className="field">
            <span>Session code</span>
            <input
              id="join-code"
              type="text"
              name="joinCode"
              autoComplete="off"
              placeholder="e.g. oak-42"
              value={joinCode}
              onChange={(event) => setJoinCode(event.target.value)}
              required
              disabled={disabled}
            />
          </label>
          <button className="secondary" type="submit" disabled={disabled}>
            Join session
          </button>
        </form>
      </div>
    </section>
  );
}

export default SetupScreen;
