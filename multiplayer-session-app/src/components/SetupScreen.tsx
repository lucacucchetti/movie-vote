import { FormEvent, useMemo, useState } from "react";
import { Catalogue, RoomOptions } from "../types";
import { selectMovies } from "../services/catalogue";
import { cleanCode } from "../services/session/SessionManager";
interface Props {
  catalogue: Catalogue | null;
  error: string | null;
  busy: boolean;
  initialCode: string;
  retry: () => void;
  onHost: (name: string, seconds: number, options: RoomOptions) => void;
  onJoin: (name: string, code: string) => void;
}
export default function SetupScreen({
  catalogue,
  error,
  busy,
  initialCode,
  retry,
  onHost,
  onJoin,
}: Props) {
  const [mode, setMode] = useState(initialCode ? "join" : "host");
  const [name, setName] = useState("");
  const [code, setCode] = useState(initialCode);
  const [region, setRegion] = useState("GB");
  const [providers, setProviders] = useState<string[]>([]);
  const [collection, setCollection] = useState<"popular" | "recent">("popular");
  const [seconds, setSeconds] = useState(120);
  const options = useMemo(
    () => ({ region, providers, collection }),
    [region, providers, collection],
  );
  const count = catalogue ? selectMovies(catalogue, options).length : 0;
  const selectedRegion = catalogue?.regions.find((r) => r.code === region);
  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (busy || !name.trim()) return;
    if (mode === "join") onJoin(name, code);
    else if (count) onHost(name, seconds, options);
  };
  return (
    <section className="setup card">
      <div className="mode-switch" aria-label="Room action">
        <button
          type="button"
          aria-pressed={mode === "host"}
          onClick={() => setMode("host")}
        >
          Create a room
        </button>
        <button
          type="button"
          aria-pressed={mode === "join"}
          onClick={() => setMode("join")}
        >
          Join friends
        </button>
      </div>
      <form onSubmit={submit} className="form">
        <label className="field">
          <span>Your name</span>
          <input
            id="player-name"
            value={name}
            onChange={(e) => setName(e.target.value)}
            maxLength={40}
            placeholder="What should we call you?"
            autoComplete="off"
            required
            disabled={busy}
          />
        </label>
        {mode === "join" ? (
          <>
            <label className="field">
              <span>Room code</span>
              <input
                value={code}
                onChange={(e) => setCode(cleanCode(e.target.value))}
                placeholder="e.g. cedar1234"
                autoComplete="off"
                autoCapitalize="none"
                spellCheck={false}
                required
                disabled={busy}
              />
            </label>
            <p className="hint">
              Your host picks the films. You just bring your opinions.
            </p>
            <button
              className="primary"
              disabled={busy || !code || !name.trim()}
            >
              {busy ? "Connecting…" : "Join the room →"}
            </button>
          </>
        ) : (
          <>
            {!catalogue && (
              <div role="status" className="notice">
                {error || "Getting the films ready…"}
                {error && (
                  <button type="button" className="text-button" onClick={retry}>
                    Try again
                  </button>
                )}
              </div>
            )}
            <label className="field">
              <span>Where are you watching?</span>
              <select
                value={region}
                onChange={(e) => {
                  setRegion(e.target.value);
                  setProviders([]);
                }}
                disabled={busy || !catalogue}
              >
                {(
                  catalogue?.regions ?? [
                    { code: "GB", name: "United Kingdom", enabled: true },
                  ]
                ).map((r) => (
                  <option key={r.code} value={r.code} disabled={!r.enabled}>
                    {r.name}
                    {!r.enabled ? " · coming soon" : ""}
                  </option>
                ))}
              </select>
            </label>
            <fieldset disabled={busy || !catalogue}>
              <legend>Your streaming services</legend>
              <p className="hint">
                Choose the subscriptions available where you’ll watch together.
              </p>
              <div className="service-grid">
                {selectedRegion?.providers.map((p) => (
                  <label
                    key={p.id}
                    className={`service ${providers.includes(p.id) ? "selected" : ""}`}
                  >
                    <input
                      type="checkbox"
                      checked={providers.includes(p.id)}
                      onChange={(e) =>
                        setProviders(
                          e.target.checked
                            ? [...providers, p.id]
                            : providers.filter((id) => id !== p.id),
                        )
                      }
                    />
                    <span className="service-mark" aria-hidden="true">
                      {p.name.slice(0, 1)}
                    </span>
                    <span>{p.name}</span>
                  </label>
                ))}
              </div>
            </fieldset>
            <fieldset disabled={busy}>
              <legend>What’s the mood?</legend>
              <div className="choice-grid">
                <label
                  className={`choice ${collection === "popular" ? "selected" : ""}`}
                >
                  <input
                    type="radio"
                    name="collection"
                    value="popular"
                    checked={collection === "popular"}
                    onChange={() => setCollection("popular")}
                  />
                  <span>
                    <strong>Popular picks</strong>
                    <small>Big favourites worth a night in</small>
                  </span>
                </label>
                <label
                  className={`choice ${collection === "recent" ? "selected" : ""}`}
                >
                  <input
                    type="radio"
                    name="collection"
                    value="recent"
                    checked={collection === "recent"}
                    onChange={() => setCollection("recent")}
                  />
                  <span>
                    <strong>Recent releases</strong>
                    <small>Something from the last two years</small>
                  </span>
                </label>
              </div>
            </fieldset>
            <label className="field">
              <span>Voting time</span>
              <select
                value={seconds}
                onChange={(e) => setSeconds(Number(e.target.value))}
                disabled={busy}
              >
                <option value={60}>1 minute · quick picks</option>
                <option value={120}>2 minutes · a little browsing</option>
                <option value={180}>3 minutes · take your time</option>
              </select>
            </label>
            <div className="selection-summary" aria-live="polite">
              <strong>
                {count
                  ? `${count} films for your room`
                  : providers.length
                    ? "No films in this selection"
                    : "Pick your services to find films"}
              </strong>
              <span>Included with a subscription · no rentals</span>
            </div>
            <button
              className="primary"
              disabled={busy || !count || !name.trim()}
            >
              {busy ? "Opening your room…" : "Let’s pick a movie →"}
            </button>
          </>
        )}
      </form>
      <p className="small-print">
        No accounts. No downloads. Just a good movie.
      </p>
    </section>
  );
}
