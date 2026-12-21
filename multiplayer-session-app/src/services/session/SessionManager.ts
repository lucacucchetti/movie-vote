import Peer, { DataConnection } from "peerjs";
import {
  Catalogue,
  MovieSummary,
  Participant,
  RoomOptions,
  SessionEvent,
  SessionState,
  VoteChoice,
  VoteSummary,
} from "../../types";
import {
  isMovie,
  isRoomOptions,
  selectMovies,
  shuffleDeck,
} from "../catalogue";
import {
  track,
  usageEnabled,
  usageConfigured,
  isTesting,
  enableTestMode,
} from "../analytics";

const timeBand = (ms: number) =>
  ms < 30000 ? "under30" : ms < 90000 ? "under90" : "longer";
const PROTOCOL = 2;
const PREFIX = "movie-vote-v2-";
const MAX_PLAYERS = 12;
const cleanName = (value: unknown) =>
  typeof value === "string" ? value.trim().slice(0, 40) : "";
export const cleanCode = (value: string) =>
  value
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]/g, "")
    .slice(0, 30);
const duration = (value: number) =>
  Math.max(30, Math.min(600, Number.isFinite(value) ? Math.round(value) : 120));
const initial = (): SessionState => ({
  role: null,
  phase: "setup",
  busy: false,
  sessionCode: "",
  durationSeconds: 120,
  participants: [],
  hostName: "",
  selfId: "",
  sessionStartedAt: null,
  sessionEndsAt: null,
  sessionEndedAt: null,
  catalogue: [],
  scoreboard: [],
  options: null,
  catalogueVersion: "",
});
const participant = (
  id: string,
  name: string,
  role: "host" | "guest",
): Participant => ({
  id,
  name,
  role,
  connected: true,
  ready: role === "host",
  done: false,
});
function isParticipant(p: unknown): p is Participant {
  if (!p || typeof p !== "object") return false;
  const v = p as Participant;
  return (
    typeof v.id === "string" &&
    typeof v.name === "string" &&
    v.name.length <= 40 &&
    ["host", "guest"].includes(v.role) &&
    typeof v.connected === "boolean" &&
    typeof v.ready === "boolean" &&
    typeof v.done === "boolean"
  );
}

export class SessionManager {
  private state = initial();
  private alert: string | null = null;
  private listeners = new Set<(event: SessionEvent) => void>();
  private peer: Peer | null = null;
  private connections = new Map<string, DataConnection>();
  private hostConnection: DataConnection | null = null;
  private votes = new Map<string, Map<string, VoteChoice>>();
  private timer: ReturnType<typeof setTimeout> | null = null;
  private connectTimer: ReturnType<typeof setTimeout> | null = null;
  private teardownTimer: ReturnType<typeof setTimeout> | null = null;
  private openedAt = 0;
  private guestReady = false;
  private exitRecorded = false;
  private clickCounted = false;
  private playedBefore = false;
  private pendingResults = new Set<string>();

  subscribe(listener: (event: SessionEvent) => void) {
    this.listeners.add(listener);
    listener({ type: "state", state: this.getState() });
    listener({ type: "alert", message: this.alert });
    return () => {
      this.listeners.delete(listener);
    };
  }
  getState = () => structuredClone(this.state);
  getAlert = () => this.alert;
  private update(patch: Partial<SessionState>) {
    this.state = { ...this.state, ...patch };
    this.emit();
  }
  private emit() {
    this.listeners.forEach((l) => l({ type: "state", state: this.getState() }));
  }
  private setAlert(message: string | null) {
    this.alert = message;
    this.listeners.forEach((l) => l({ type: "alert", message }));
  }
  private send(conn: DataConnection, message: object) {
    if (conn.open) conn.send({ ...message, protocol: PROTOCOL });
  }
  private broadcast(message: object) {
    this.connections.forEach((c) => this.send(c, message));
  }
  private broadcastParticipants() {
    this.broadcast({
      type: "participants",
      participants: this.state.participants,
    });
  }
  private connectionTimeout() {
    this.connectTimer = setTimeout(
      () =>
        this.fail(
          "The connection took too long. Try again, or switch networks.",
        ),
      20000,
    );
  }
  private connected() {
    if (this.connectTimer) clearTimeout(this.connectTimer);
    this.connectTimer = null;
  }
  private fail(message: string) {
    track("connection-failed");
    this.reset(message);
  }
  private bindPeerErrors(peer: Peer) {
    peer.on("error", () => {
      if (this.peer === peer && this.state.phase !== "ended")
        this.fail(
          "Could not connect to the room. Check the code and try again.",
        );
    });
    peer.on("disconnected", () => {
      if (this.peer !== peer || this.state.phase === "ended") return;
      this.setAlert(
        "The room service disconnected. Existing connections may still work.",
      );
      if (!peer.destroyed) peer.reconnect();
    });
  }

  hostCreateLobby = (
    name: string,
    seconds: number,
    catalogue: Catalogue,
    options: RoomOptions,
  ): void => {
    if (this.peer || this.state.busy || !cleanName(name)) return;
    const deck = shuffleDeck(selectMovies(catalogue, options));
    if (!deck.length) {
      this.setAlert("No films match those services. Try another selection.");
      return;
    }
    this.reset();
    const words = [
      "amber",
      "cedar",
      "maple",
      "orbit",
      "peach",
      "river",
      "coral",
      "olive",
    ];
    const random = crypto.getRandomValues(new Uint32Array(2));
    const code = `${words[random[0] % words.length]}${1000 + (random[1] % 9000)}`;
    this.update({ busy: true });
    this.setAlert("Opening your room…");
    const peer = new Peer(PREFIX + code, { secure: true, debug: 0 });
    this.peer = peer;
    this.connectionTimeout();
    this.bindPeerErrors(peer);
    peer.on("open", (id) => {
      if (this.peer !== peer) return;
      this.connected();
      this.setAlert(null);
      this.update({
        role: "host",
        phase: "lobby",
        busy: false,
        sessionCode: code,
        selfId: id,
        hostName: cleanName(name),
        durationSeconds: duration(seconds),
        participants: [participant(id, cleanName(name), "host")],
        catalogue: deck,
        options: structuredClone(options),
        catalogueVersion: catalogue.version,
        catalogueProvider: catalogue.provider ?? "watchmode",
      });
      this.openedAt = Date.now();
      track("room-created");
      track("country-" + options.region);
      for (const service of new Set(options.providers))
        track("service-" + service);
    });
    peer.on("connection", (conn) => {
      if (this.peer !== peer) {
        conn.close();
        return;
      }
      // Unjoined connections are bounded too; never replace a connection for an existing peer.
      if (
        this.state.phase !== "lobby" ||
        this.connections.size >= MAX_PLAYERS - 1 ||
        this.connections.has(conn.peer)
      ) {
        conn.on("open", () => this.send(conn, { type: "locked" }));
        setTimeout(() => conn.close(), 1000);
        return;
      }
      this.connections.set(conn.peer, conn);
      const joinTimeout = setTimeout(() => {
        if (!this.state.participants.some((p) => p.id === conn.peer && p.ready))
          conn.close();
      }, 20000);
      conn.on("data", (payload) => {
        if (this.connections.get(conn.peer) === conn)
          this.hostMessage(conn, payload);
      });
      conn.on("close", () => {
        clearTimeout(joinTimeout);
        if (this.connections.get(conn.peer) !== conn) return;
        this.connections.delete(conn.peer);
        if (this.state.phase === "ended") return;
        if (
          this.state.phase === "active" &&
          this.state.participants.some((p) => p.id === conn.peer)
        )
          track("guest-disconnected");
        // Freeze the active roster, so someone leaving cannot turn a partial vote into a unanimous match.
        const participants =
          this.state.phase === "lobby"
            ? this.state.participants.filter((p) => p.id !== conn.peer)
            : this.state.participants.map((p) =>
                p.id === conn.peer ? { ...p, connected: false } : p,
              );
        this.update({ participants });
        this.broadcastParticipants();
      });
      conn.on("error", () => conn.close());
    });
  };

  guestJoin = (name: string, rawCode: string): void => {
    const code = cleanCode(rawCode);
    if (this.peer || this.state.busy || !cleanName(name) || !code) return;
    this.reset();
    track("join-attempt");
    this.update({ busy: true, sessionCode: code });
    this.setAlert("Joining the room…");
    const peer = new Peer({ secure: true, debug: 0 });
    this.peer = peer;
    this.connectionTimeout();
    this.bindPeerErrors(peer);
    peer.on("open", (id) => {
      if (this.peer !== peer) return;
      this.update({ selfId: id });
      const conn = peer.connect(PREFIX + code, { reliable: true });
      this.hostConnection = conn;
      conn.on("open", () =>
        this.send(conn, { type: "join", name: cleanName(name) }),
      );
      conn.on("data", (payload) => {
        if (this.hostConnection === conn) this.guestMessage(payload);
      });
      conn.on("close", () => {
        if (this.hostConnection !== conn) return;
        if (this.state.phase === "ended") this.closePeers();
        else this.fail("The host disconnected. Ask them to create a new room.");
      });
      conn.on("error", () => {
        if (this.hostConnection === conn)
          this.fail("Connection lost. Please join a new room.");
      });
    });
  };

  private hostMessage(conn: DataConnection, payload: unknown) {
    if (!payload || typeof payload !== "object") return;
    const m = payload as Record<string, unknown>;
    if (m.protocol !== PROTOCOL) {
      this.send(conn, { type: "locked" });
      return;
    }
    if (m.type === "join") {
      if (this.state.phase !== "lobby" || !cleanName(m.name)) {
        this.send(conn, { type: "locked" });
        return;
      }
      if (this.state.participants.some((p) => p.id === conn.peer)) return;
      this.update({
        participants: [
          ...this.state.participants,
          participant(conn.peer, cleanName(m.name), "guest"),
        ],
      });
      this.send(conn, {
        type: "config",
        testing: isTesting(),
        catalogue: this.state.catalogue,
        catalogueVersion: this.state.catalogueVersion,
        catalogueProvider: this.state.catalogueProvider,
        options: this.state.options,
        durationSeconds: this.state.durationSeconds,
        participants: this.state.participants,
      });
      this.broadcastParticipants();
      return;
    }
    if (!this.state.participants.some((p) => p.id === conn.peer)) return;
    if (m.type === "ready" && this.state.phase === "lobby") {
      if (!this.guestReady) {
        this.guestReady = true;
        track("first-guest");
        track("join-" + timeBand(Date.now() - this.openedAt));
      }
      this.update({
        participants: this.state.participants.map((p) =>
          p.id === conn.peer ? { ...p, ready: true } : p,
        ),
      });
      this.broadcastParticipants();
      return;
    }
    if (
      m.type === "vote" &&
      typeof m.movieId === "string" &&
      (m.choice === "yes" || m.choice === "no")
    ) {
      this.recordVote(conn.peer, m.movieId, m.choice);
      return;
    }
    if (m.type === "watch-opened" && this.state.phase === "ended") {
      this.countMovieNight();
      return;
    }
    if (m.type === "results-received" && this.state.phase === "ended") {
      this.pendingResults.delete(conn.peer);
      if (
        !this.pendingResults.size &&
        (!this.awaitingClick() || this.clickCounted)
      )
        this.closePeers();
    }
  }

  private guestMessage(payload: unknown) {
    if (!payload || typeof payload !== "object") return;
    const m = payload as Record<string, unknown>;
    if (m.protocol !== PROTOCOL) {
      this.fail("This room uses a different version. Refresh and try again.");
      return;
    }
    if (m.type === "locked") {
      this.fail(
        "This room has started, finished, or is full. Ask the host for a new room.",
      );
      return;
    }
    if (m.type === "config" && this.state.phase === "setup") {
      if (
        !Array.isArray(m.catalogue) ||
        !m.catalogue.length ||
        m.catalogue.length > 50 ||
        !m.catalogue.every(isMovie) ||
        !Array.isArray(m.participants) ||
        m.participants.length > MAX_PLAYERS ||
        !m.participants.every(isParticipant) ||
        !isRoomOptions(m.options) ||
        typeof m.catalogueVersion !== "string" ||
        typeof m.durationSeconds !== "number"
      ) {
        this.fail(
          "The room sent an invalid movie list. Ask the host to create a new room.",
        );
        return;
      }
      if (m.testing === true) enableTestMode();
      this.connected();
      this.setAlert(null);
      this.update({
        role: "guest",
        phase: "lobby",
        busy: false,
        catalogue: m.catalogue,
        catalogueVersion: String(m.catalogueVersion),
        catalogueProvider:
          m.catalogueProvider === "movieofthenight"
            ? "movieofthenight"
            : m.catalogueProvider === "demo"
              ? "demo"
              : "watchmode",
        options: m.options,
        durationSeconds: duration(m.durationSeconds),
        participants: m.participants,
        hostName: m.participants.find((p) => p.role === "host")?.name ?? "Host",
      });
      if (this.hostConnection)
        this.send(this.hostConnection, { type: "ready" });
      track("room-joined");
      return;
    }
    if (
      m.type === "participants" &&
      this.state.phase !== "ended" &&
      Array.isArray(m.participants) &&
      m.participants.length <= MAX_PLAYERS &&
      m.participants.every(isParticipant)
    ) {
      this.update({ participants: m.participants });
      return;
    }
    if (
      m.type === "start" &&
      this.state.phase === "lobby" &&
      typeof m.remainingMs === "number" &&
      m.remainingMs > 0 &&
      m.remainingMs <= 600000
    ) {
      const now = Date.now();
      this.update({
        phase: "active",
        sessionStartedAt: now,
        sessionEndsAt: now + m.remainingMs,
      });
      return;
    }
    if (
      m.type === "end" &&
      this.state.phase === "active" &&
      Array.isArray(m.scoreboard) &&
      m.scoreboard.length <= 50
    ) {
      const valid = m.scoreboard.every(
        (v: VoteSummary) =>
          v &&
          isMovie(v.movie) &&
          Number.isInteger(v.yes) &&
          Number.isInteger(v.no) &&
          Array.isArray(v.yesVoters) &&
          v.yesVoters.every((n) => typeof n === "string") &&
          typeof v.unanimous === "boolean",
      );
      if (!valid) {
        this.fail("The room results could not be read.");
        return;
      }
      this.update({
        phase: "ended",
        sessionEndedAt: Date.now(),
        sessionEndsAt: null,
        scoreboard: m.scoreboard,
      });
      if (this.hostConnection)
        this.send(this.hostConnection, { type: "results-received" });
      this.teardownTimer = setTimeout(
        () => this.closePeers(),
        this.awaitingClick() ? 120000 : 5000,
      );
    }
  }

  hostBeginSession = () => {
    if (this.state.role !== "host" || this.state.phase !== "lobby") return;
    if (
      this.state.participants.length < 2 ||
      this.state.participants.some((p) => !p.ready)
    ) {
      this.setAlert(
        "Wait for at least one friend and for everyone to be ready.",
      );
      return;
    }
    this.setAlert(null);
    const now = Date.now(),
      ms = this.state.durationSeconds * 1000;
    this.update({
      phase: "active",
      sessionStartedAt: now,
      sessionEndsAt: now + ms,
    });
    this.broadcast({ type: "start", remainingMs: ms });
    this.timer = setTimeout(this.hostEndSession, ms);
    track("session-started");
    if (this.playedBefore) track("replay-started");
    const n = this.state.participants.length;
    track(n === 2 ? "size-pair" : n <= 4 ? "size-small" : "size-large");
  };
  submitVote = (movie: MovieSummary, choice: VoteChoice): boolean => {
    if (
      this.state.phase !== "active" ||
      Date.now() >= (this.state.sessionEndsAt ?? 0)
    )
      return false;
    if (this.state.role === "host")
      return this.recordVote(this.state.selfId, movie.id, choice);
    if (!this.hostConnection?.open) {
      this.setAlert("Your connection dropped. This vote was not sent.");
      return false;
    }
    this.send(this.hostConnection, { type: "vote", movieId: movie.id, choice });
    return true;
  };
  private recordVote(id: string, movieId: string, choice: VoteChoice): boolean {
    if (
      this.state.phase !== "active" ||
      Date.now() >= (this.state.sessionEndsAt ?? 0) ||
      !this.state.participants.some((p) => p.id === id && p.connected) ||
      !this.state.catalogue.some((m) => m.id === movieId)
    )
      return false;
    const votes = this.votes.get(movieId) ?? new Map<string, VoteChoice>();
    votes.set(id, choice);
    this.votes.set(movieId, votes);
    const participants = this.state.participants.map((p) => ({
      ...p,
      done: this.state.catalogue.every((m) => this.votes.get(m.id)?.has(p.id)),
    }));
    this.update({ participants });
    this.broadcastParticipants();
    if (participants.every((p) => p.done)) this.hostEndSession();
    return true;
  }
  hostEndSession = () => {
    if (this.state.role !== "host" || this.state.phase !== "active") return;
    if (this.timer) clearTimeout(this.timer);
    this.timer = null;
    const scoreboard: VoteSummary[] = this.state.catalogue
      .filter((m) => this.votes.has(m.id))
      .map((movie) => {
        const votes = this.votes.get(movie.id)!;
        const yesVoters = this.state.participants
          .filter((p) => votes.get(p.id) === "yes")
          .map((p) => p.name);
        const no = [...votes.values()].filter((v) => v === "no").length;
        return {
          movie,
          yes: yesVoters.length,
          no,
          yesVoters,
          votes: Object.fromEntries(votes),
          unanimous: yesVoters.length === this.state.participants.length,
        };
      })
      .sort(
        (a, b) =>
          b.yes - a.yes ||
          a.no - b.no ||
          a.movie.title.localeCompare(b.movie.title),
      );
    this.pendingResults = new Set(
      [...this.connections.values()]
        .filter(
          (c) => c.open && this.state.participants.some((p) => p.id === c.peer),
        )
        .map((c) => c.peer),
    );
    this.update({
      phase: "ended",
      sessionEndedAt: Date.now(),
      sessionEndsAt: null,
      scoreboard,
    });
    this.broadcast({ type: "end", scoreboard });
    track("session-completed");
    this.playedBefore = true;
    if (scoreboard.some((s) => s.unanimous)) {
      track("match-found");
      track("match-" + timeBand(Date.now() - this.state.sessionStartedAt!));
    }
    this.teardownTimer = setTimeout(
      () => this.closePeers(),
      this.awaitingClick() ? 120000 : 5000,
    );
  };
  // Only the host can count the round. Never send the movie, service or URL.
  private awaitingClick() {
    const winner = this.state.scoreboard[0];
    return (
      usageConfigured && usageEnabled() && winner?.unanimous && winner.yes >= 2
    );
  }
  private countMovieNight() {
    if (
      this.clickCounted ||
      !this.awaitingClick() ||
      Date.now() - this.state.sessionEndedAt! >= 120000
    )
      return;
    this.clickCounted = true;
    track("movie-night");
    if (!this.pendingResults.size) this.closePeers();
  }
  watchOpened = () => {
    if (this.state.phase !== "ended" || !usageEnabled()) return;
    track("watch-click");
    if (!this.awaitingClick()) return;
    if (this.state.role === "host") this.countMovieNight();
    else if (this.hostConnection?.open)
      this.send(this.hostConnection, { type: "watch-opened" });
  };
  recordExit = () => {
    if (this.exitRecorded || this.state.role !== "host") return;
    if (this.state.phase === "active") track("session-abandoned");
    else if (this.state.phase === "lobby")
      track(this.guestReady ? "lobby-group-exit" : "lobby-solo-exit");
    this.exitRecorded = true;
  };
  reset = (message?: string) => {
    this.recordExit();
    this.exitRecorded = false;
    this.guestReady = false;
    this.clickCounted = false;
    this.closePeers();
    this.votes.clear();
    this.pendingResults.clear();
    this.state = initial();
    this.emit();
    this.setAlert(message ?? null);
  };
  private closePeers() {
    for (const timer of [this.timer, this.connectTimer, this.teardownTimer])
      if (timer) clearTimeout(timer);
    this.timer = this.connectTimer = this.teardownTimer = null;
    const connections = [...this.connections.values()],
      host = this.hostConnection,
      peer = this.peer;
    this.connections.clear();
    this.hostConnection = null;
    this.peer = null;
    connections.forEach((c) => c.close());
    host?.close();
    peer?.destroy();
  }
}
export default new SessionManager();
