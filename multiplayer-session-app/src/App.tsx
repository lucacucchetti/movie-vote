import { useEffect, useRef, useState } from "react";
import { QRCodeSVG } from "qrcode.react";
import "./styles.css";
import SetupScreen from "./components/SetupScreen";
import MovieCard from "./components/MovieCard";
import ParticipantList from "./components/ParticipantList";
import { useSessionController } from "./hooks/useSessionController";
import { Catalogue, VoteChoice } from "./types";
import { loadCatalogue, watchLinks } from "./services/catalogue";
import { cleanCode } from "./services/session/SessionManager";
import {
  setUsageEnabled,
  track,
  usageEnabled,
  usageConfigured,
  visitSource,
  isTesting,
  enableTestMode,
  privacyRequested,
  trackOnce,
} from "./services/analytics";
import { formatDuration } from "./utils/format";

export default function App() {
  const { state: s, alert, actions } = useSessionController();
  const [catalogue, setCatalogue] = useState<Catalogue | null>(null),
    [catalogueError, setCatalogueError] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0),
    [index, setIndex] = useState(0),
    [now, setNow] = useState(Date.now());
  const [copyMessage, setCopyMessage] = useState(""),
    [usage, setUsage] = useState(usageEnabled);
  const [initialCode, setInitialCode] = useState(
    cleanCode(
      new URLSearchParams(window.location.hash.slice(1)).get("join") ?? "",
    ),
  );
  useEffect(() => {
    if (s.phase !== "setup" && s.phase !== "ended") return;
    const readInvitation = () => {
      if (new URLSearchParams(location.hash.slice(1)).get("test") === "1") {
        enableTestMode();
        setUsage(false);
      }
      const code = cleanCode(
        new URLSearchParams(window.location.hash.slice(1)).get("join") ?? "",
      );
      if (code) {
        actions.reset();
        setInitialCode(code);
      }
    };
    window.addEventListener("hashchange", readInvitation);
    return () => window.removeEventListener("hashchange", readInvitation);
  }, [s.phase, actions.reset]);
  const visited = useRef(false),
    touch = useRef<{ x: number; y: number } | null>(null);
  useEffect(() => {
    if (!visited.current) {
      visited.current = true;
      track("visit");
      track(visitSource());
    }
  }, []);
  useEffect(() => {
    let active = true;
    setCatalogueError(null);
    loadCatalogue()
      .then((c) => {
        if (active) setCatalogue(c);
      })
      .catch((e) => {
        if (active) {
          setCatalogueError(e.message);
          trackOnce("catalog-error");
        }
      });
    return () => {
      active = false;
    };
  }, [attempt]);
  useEffect(() => {
    setIndex(0);
  }, [s.sessionStartedAt]);
  useEffect(() => {
    if (s.phase !== "active") return;
    setNow(Date.now());
    const id = setInterval(() => setNow(Date.now()), 250);
    return () => clearInterval(id);
  }, [s.phase]);
  useEffect(() => {
    if (!["lobby", "active"].includes(s.phase)) return;
    const warn = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = "";
    };
    const exit = (e: PageTransitionEvent) => {
      if (!e.persisted) actions.recordExit();
    };
    window.addEventListener("pagehide", exit);
    window.addEventListener("beforeunload", warn);
    return () => {
      window.removeEventListener("pagehide", exit);
      window.removeEventListener("beforeunload", warn);
    };
  }, [s.phase]);
  const remaining = Math.max(
    0,
    Math.ceil(((s.sessionEndsAt ?? 0) - now) / 1000),
  );
  const invite = `${window.location.origin}${window.location.pathname}#join=${s.sessionCode}${isTesting() ? "&test=1" : ""}`;
  const vote = (choice: VoteChoice) => {
    const movie = s.catalogue[index];
    if (movie && actions.submitVote(movie, choice)) setIndex((i) => i + 1);
  };
  const reset = () => {
    actions.reset();
    setInitialCode("");
    history.replaceState(
      null,
      "",
      window.location.pathname + (isTesting() ? "#test=1" : ""),
    );
    setCopyMessage("");
  };
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(invite);
      setCopyMessage("Link copied!");
    } catch {
      setCopyMessage("Copy the invitation link below.");
    }
  };
  const share = async () => {
    try {
      if (navigator.share)
        await navigator.share({
          title: "Movie Vote",
          text: "Help pick tonight’s movie",
          url: invite,
        });
      else await copy();
    } catch {
      /* cancelled */
    }
  };
  const winner = s.scoreboard.find((v) => v.yes > 0);
  const links = winner ? watchLinks(catalogue, s.options, winner.movie.id) : [];
  useEffect(() => {
    if (
      winner &&
      catalogue?.provider === "movieofthenight" &&
      catalogue.version === s.catalogueVersion &&
      !links.length
    )
      trackOnce("link-missing");
  }, [winner, catalogue, s.catalogueVersion, links.length]);
  return (
    <main className="container">
      {isTesting() && (
        <div className="notice" role="status">
          Test mode · Usage counts are off for this tab and its invitation
          links. <a href="/">Exit test mode</a>
        </div>
      )}
      <nav className="topbar">
        <a className="brand" href="/" aria-label="Movie Vote home">
          <span className="brand-mark" aria-hidden="true">
            ▶
          </span>{" "}
          movie<span>vote</span>
        </a>
        <span className="top-note">LESS SCROLLING. MORE WATCHING.</span>
      </nav>
      {s.phase === "setup" && (
        <header className="hero">
          <p className="eyebrow">THE GROUP CHAT CAN REST NOW</p>
          <h1>
            Good company.
            <br />
            <em>Great movie.</em>
          </h1>
          <p>
            Find a film you all want to watch.
            <br />
            Pick your services, invite your people, and vote.
          </p>
          <div className="steps">
            <span>
              <b>01</b> Make a room
            </span>
            <span>
              <b>02</b> Vote together
            </span>
            <span>
              <b>03</b> Press play
            </span>
          </div>
        </header>
      )}
      {alert && (
        <div className="notice" role="status">
          {alert}
          {s.busy && (
            <button className="text-button" onClick={reset}>
              Cancel
            </button>
          )}
        </div>
      )}
      {s.phase === "setup" && (
        <SetupScreen
          catalogue={catalogue}
          error={catalogueError}
          busy={s.busy}
          key={initialCode}
          initialCode={initialCode}
          retry={() => setAttempt((a) => a + 1)}
          onHost={(name, seconds, options) =>
            catalogue &&
            actions.hostCreateLobby(name, seconds, catalogue, options)
          }
          onJoin={actions.guestJoin}
        />
      )}
      {s.phase === "lobby" && (
        <section className="card lobby">
          <p className="eyebrow">YOUR MOVIE NIGHT</p>
          <h1>{s.role === "host" ? "Bring your people." : "You’re in."}</h1>
          <p className="muted">
            {s.role === "host"
              ? "Send the link or let friends scan the code."
              : `Waiting for ${s.hostName} to start the round.`}
          </p>
          <div className="invite">
            <div>
              <span className="eyebrow">ROOM CODE</span>
              <strong className="room-code">{s.sessionCode}</strong>
              <div className="button-row">
                <button className="primary" onClick={share}>
                  Share invitation
                </button>
                <button className="secondary" onClick={copy}>
                  Copy link
                </button>
              </div>
              <p role="status" className="hint">
                {copyMessage}
              </p>
            </div>
            <QRCodeSVG
              value={invite}
              size={132}
              marginSize={2}
              title="Scan to join this movie room"
            />
          </div>
          <label className="field invite-link">
            <span>Invitation link</span>
            <input readOnly value={invite} onFocus={(e) => e.target.select()} />
          </label>
          <div className="room-facts">
            <span>{s.catalogue.length} films</span>
            <span>{formatDuration(s.durationSeconds)} to vote</span>
            <span>
              {catalogue?.regions.find((r) => r.code === s.options?.region)
                ?.name ?? s.options?.region}
            </span>
          </div>
          <h2>
            Who’s here <span className="count">{s.participants.length}/12</span>
          </h2>
          <ParticipantList participants={s.participants} selfId={s.selfId} />
          {s.role === "host" && (
            <button
              className="primary full"
              onClick={actions.beginSession}
              disabled={
                s.participants.length < 2 ||
                s.participants.some((p) => !p.ready)
              }
            >
              {s.participants.length < 2
                ? "Waiting for a friend…"
                : "Everyone here? Start voting →"}
            </button>
          )}
          <p className="hint">
            Keep the host’s tab open. Everyone needs to join before the round
            starts.
          </p>
          <button className="text-button" onClick={reset}>
            Leave room
          </button>
        </section>
      )}
      {s.phase === "active" && (
        <section className="card voting">
          <div className="round-top">
            <div>
              <p className="eyebrow">FOLLOW YOUR TASTE</p>
              <h1>Would you watch it?</h1>
            </div>
            <span
              className={`timer ${remaining < 15 ? "urgent" : ""}`}
              role="timer"
            >
              {formatDuration(remaining)}
            </span>
          </div>
          <div
            className="progress"
            aria-label={`${index} of ${s.catalogue.length} films reviewed`}
          >
            <span style={{ width: `${(index / s.catalogue.length) * 100}%` }} />
          </div>
          {s.catalogue[index] ? (
            <div
              onTouchStart={(e) => {
                touch.current = {
                  x: e.touches[0].clientX,
                  y: e.touches[0].clientY,
                };
              }}
              onTouchEnd={(e) => {
                if (!touch.current) return;
                const dx = e.changedTouches[0].clientX - touch.current.x,
                  dy = e.changedTouches[0].clientY - touch.current.y;
                touch.current = null;
                if (Math.abs(dx) > 90 && Math.abs(dx) > Math.abs(dy) * 1.5)
                  vote(dx > 0 ? "yes" : "no");
              }}
            >
              <MovieCard
                movie={s.catalogue[index]}
                index={index}
                total={s.catalogue.length}
              >
                <div className="vote-actions">
                  <button
                    className="vote-no"
                    onClick={() => vote("no")}
                    disabled={!remaining}
                  >
                    × <span>Pass</span>
                  </button>
                  <button
                    className="vote-yes"
                    onClick={() => vote("yes")}
                    disabled={!remaining}
                  >
                    ♡ <span>I’d watch it</span>
                  </button>
                </div>
              </MovieCard>
            </div>
          ) : (
            <div className="deck-complete">
              <span aria-hidden="true">✦</span>
              <h2>You’ve seen the whole deck.</h2>
              <p>Waiting for everyone else to finish.</p>
            </div>
          )}
          {!remaining && (
            <p role="status" className="notice">
              Time’s up. Waiting for the host to share results…
            </p>
          )}
          <div className="round-footer">
            <button
              className="text-button"
              disabled={!index || !remaining}
              onClick={() => setIndex((i) => Math.max(0, i - 1))}
            >
              ← Change previous vote
            </button>
            {s.role === "host" && (
              <button className="text-button" onClick={actions.endSession}>
                Finish round
              </button>
            )}
          </div>
          <details className="room-people">
            <summary>{s.participants.length} people in this room</summary>
            <ParticipantList participants={s.participants} selfId={s.selfId} />
          </details>
        </section>
      )}
      {s.phase === "ended" && (
        <section className="card results">
          <p className="eyebrow">TONIGHT’S SHORTLIST</p>
          <h1>
            {winner?.unanimous
              ? "That’s a match."
              : winner
                ? "Your next movie?"
                : "Another round?"}
          </h1>
          <p className="muted">
            {winner?.unanimous
              ? "Everyone said yes. Get the popcorn."
              : winner
                ? "Your group’s favourites, with the most yes votes first."
                : "No yes votes this time. Try a different selection."}
          </p>
          {winner && (
            <div className="winner">
              <span className="winner-label">
                {winner.unanimous
                  ? "EVERYONE’S IN"
                  : `${winner.yes} OF ${s.participants.length} SAID YES`}
              </span>
              <MovieCard movie={winner.movie} size="medium">
                {links.length > 0 && (
                  <div className="watch-links">
                    {links.map(({ id, link, name }) => (
                      <a
                        key={id}
                        href={link}
                        onClick={actions.watchOpened}
                        target="_blank"
                        rel="noopener noreferrer"
                      >
                        Watch on {name} <span aria-hidden="true">↗</span>
                      </a>
                    ))}
                  </div>
                )}
                <p className="hint">Liked by {winner.yesVoters.join(", ")}</p>
              </MovieCard>
            </div>
          )}
          {s.scoreboard.filter((v) => v.yes > 0 && v !== winner).length > 0 && (
            <>
              <h2>Also in the running</h2>
              <div className="shortlist">
                {s.scoreboard
                  .filter((v) => v.yes > 0 && v !== winner)
                  .slice(0, 4)
                  .map((v) => (
                    <div key={v.movie.id}>
                      <strong>{v.movie.title}</strong>
                      <span>
                        {v.yes} yes · {v.no} pass
                        {v.unanimous ? " · everyone agreed" : ""}
                      </span>
                    </div>
                  ))}
              </div>
            </>
          )}
          <p className="hint">
            Availability can change. Check your streaming app before settling
            in.
          </p>
          <button className="primary full" onClick={reset}>
            Plan another movie night →
          </button>
        </section>
      )}
      <footer className="footer">
        <p>Made for a good night in.</p>
        <p className="credits">
          {(s.catalogueProvider ?? catalogue?.provider) ===
          "movieofthenight" ? (
            <>
              Streaming availability metadata and images are provided by{" "}
              <a
                href="https://www.movieofthenight.com/about/api"
                target="_blank"
                rel="noreferrer"
              >
                Streaming Availability API by Movie of the Night
              </a>
              .
            </>
          ) : (s.catalogueProvider ?? catalogue?.provider) === "demo" ? (
            "Fictional demonstration catalog."
          ) : (
            <>
              Movie data from{" "}
              <a
                href="https://www.watchmode.com"
                target="_blank"
                rel="noreferrer"
              >
                Watchmode
              </a>
              . Posters via TMDB.
            </>
          )}
        </p>
        <details className="privacy">
          <summary>Privacy & usage</summary>
          <p>
            No account is needed. Room names and votes travel to the host and
            are held in browser memory. The host sees votes and shares results
            with the room. Rooms disappear when the host leaves.
          </p>
          {usageConfigured ? (
            <>
              <p>
                We count visits by broad source and device type, selected
                country and services, room size, timing ranges, errors, matches
                and watch clicks. Events contain no names, room codes, film
                titles, full referral URLs or visitor IDs. After a match the
                host can receive a click signal for up to two minutes to count
                the round once. It omits the service and link.
              </p>
              <label className="usage-toggle">
                <input
                  type="checkbox"
                  checked={usage && !isTesting()}
                  onChange={(e) => {
                    setUsage(e.target.checked);
                    setUsageEnabled(e.target.checked);
                  }}
                  disabled={privacyRequested() || isTesting()}
                />
                Allow usage counts
              </label>
              {privacyRequested() && (
                <p>
                  Usage counts are off because of your browser’s privacy
                  preference.
                </p>
              )}
            </>
          ) : (
            <p>App usage counting is currently disabled.</p>
          )}
          {usageConfigured && (
            <p>
              Private access logs retain request time, path, browser user-agent
              and response details for 14 days. IP addresses, query strings,
              referrers and cookies are excluded. Access logging records
              ordinary page requests independently of the usage-count setting.
            </p>
          )}
          <p>
            Hosting, PeerJS connection services and poster providers receive the
            network information needed to serve requests. We use no advertising
            cookies or cross-site tracking. If usage counts are enabled, a local
            preference remembers your choice.
          </p>
        </details>
      </footer>
    </main>
  );
}
