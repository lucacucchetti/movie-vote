import Peer, { DataConnection } from "peerjs";
import {
  MovieSummary,
  Participant,
  Role,
  SessionEvent,
  SessionPhase,
  SessionState,
  VoteChoice,
  VoteSummary,
} from "../../types";
import { getPosterUrl } from "../../utils/media";

const DEFAULT_CATALOGUE_URL = "./catalogue.json";
const HOST_DEFAULT_SESSION_SECONDS = 60;
const MIN_SESSION_SECONDS = 10;
const MAX_SESSION_SECONDS = 600;
const POSTER_PREFETCH_LIMIT = 50;

const PEER_CONFIG = {
  secure: true,
  debug: 2 as const,
};

type SessionListener = (event: SessionEvent) => void;

type HostIncomingMessage =
  | { type: "join"; name?: string; peerId?: string }
  | { type: "vote"; movieId: string; choice: VoteChoice; voterId: string };

type GuestIncomingMessage =
  | { type: "participants"; participants: Participant[] }
  | { type: "session-config"; durationSeconds: number }
  | { type: "session-started"; startedAt: number; endsAt: number; durationSeconds: number }
  | { type: "session-ended"; startedAt: number | null; endedAt: number; participants: Participant[]; scoreboard: VoteSummary[] }
  | { type: "session-locked"; phase: "active" | "ended" };

interface InternalVoteRecord {
  movie: MovieSummary;
  votes: Record<string, VoteChoice>;
}

function clampDuration(value: number): number {
  if (!Number.isFinite(value)) {
    return HOST_DEFAULT_SESSION_SECONDS;
  }
  return Math.max(MIN_SESSION_SECONDS, Math.min(MAX_SESSION_SECONDS, Math.round(value)));
}

async function fetchCatalogue(url: string): Promise<MovieSummary[]> {
  // The catalogue is updated independently from the hashed application bundle.
  // Always revalidate it so an older browser cache cannot outlive a catalogue release.
  const response = await fetch(url, { cache: "no-store" });
  if (!response.ok) {
    throw new Error(`Catalogue fetch failed with status ${response.status}`);
  }
  const data = (await response.json()) as MovieSummary[];
  return Array.isArray(data) ? data : [];
}

function cloneVoteSummary(summary: VoteSummary): VoteSummary {
  return {
    movie: { ...summary.movie },
    yes: summary.yes,
    no: summary.no,
    votes: { ...summary.votes },
    unanimous: summary.unanimous,
    yesVoters: [...summary.yesVoters],
  };
}

function cloneState(state: SessionState): SessionState {
  return {
    ...state,
    participants: [...state.participants],
    catalogue: state.catalogue.map((item) => ({ ...item })),
    scoreboard: state.scoreboard.map((entry) => cloneVoteSummary(entry)),
  };
}

export class SessionManager {
  private state: SessionState = {
    role: null,
    phase: "setup",
    sessionCode: "",
    durationSeconds: HOST_DEFAULT_SESSION_SECONDS,
    participants: [],
    hostName: "",
    selfId: "",
    sessionStartedAt: null,
    sessionEndsAt: null,
    sessionEndedAt: null,
    catalogue: [],
    scoreboard: [],
  };

  private alert: string | null = null;

  private listeners = new Set<SessionListener>();

  private peer: Peer | null = null;
  private connections: DataConnection[] = [];
  private hostConnection: DataConnection | null = null;
  private sessionTimer: number | null = null;
  private teardownTimer: number | null = null;

  private participantsMap = new Map<string, Participant>();
  private scoreboardMap = new Map<string, InternalVoteRecord>();
  private catalogueCache: MovieSummary[] = [];
  private catalogueMap = new Map<string, MovieSummary>();
  private cataloguePromise: Promise<MovieSummary[]> | null = null;

  private sessionPhaseRef: SessionPhase = "setup";
  private sessionEndsAtRef: number | null = null;
  private sessionStartedAtRef: number | null = null;

  subscribe(listener: SessionListener): () => void {
    this.listeners.add(listener);
    listener({ type: "state", state: cloneState(this.state) });
    listener({ type: "alert", message: this.alert });
    return () => {
      this.listeners.delete(listener);
    };
  }

  getState(): SessionState {
    return cloneState(this.state);
  }

  getAlert(): string | null {
    return this.alert;
  }

  hostCreateLobby = async (name: string, durationSeconds: number): Promise<void> => {
    if (this.peer) {
      return;
    }
    console.log("[session] hostCreateLobby invoked", { name, durationSeconds });
    this.resetInternalState();
    this.setAlert("Creating session…");

    const catalogue = await this.ensureCatalogueLoaded();
    console.log("[session] catalogue ready", { items: catalogue.length });
    if (!catalogue.length) {
      this.setAlert("Unable to load catalogue. Check that catalogue.json is deployed.");
    }

    const code = this.generateSessionCode();
    console.log("[session] creating host peer", { code, durationSeconds: clampDuration(durationSeconds) });
    const peer = new Peer(code, PEER_CONFIG);
    this.peer = peer;

    peer.on("open", (id) => {
      console.log("[session] host peer open", { id });
      this.setAlert(null);
      this.sessionPhaseRef = "lobby";
      this.state = {
        ...this.state,
        role: "host",
        phase: "lobby",
        sessionCode: code,
        durationSeconds: clampDuration(durationSeconds),
        selfId: id,
        sessionStartedAt: null,
        sessionEndedAt: null,
        sessionEndsAt: null,
        catalogue: catalogue.map((item) => ({ ...item })),
        scoreboard: [],
      };
      this.participantsMap = new Map([[id, { id, name, role: "host" }]]);
      this.syncParticipants();
      this.emitState();
    });

    peer.on("connection", (conn) => {
      console.log("[session] host received connection", { peer: conn.peer });
      if (this.sessionPhaseRef === "active" || this.sessionPhaseRef === "ended") {
        conn.on("open", () => {
          conn.send({ type: "session-locked", phase: this.sessionPhaseRef as "active" | "ended" });
          conn.close();
        });
        return;
      }

      this.connections.push(conn);

      conn.on("data", (payload: unknown) => {
        console.debug("[session] host received data", { from: conn.peer, payload });
        this.handleHostMessage(conn, payload as HostIncomingMessage);
      });

      conn.on("close", () => {
        console.log("[session] host connection closed", { peer: conn.peer });
        this.connections = this.connections.filter((entry) => entry !== conn);
        this.removeParticipant(conn.peer);
      });

      conn.on("error", (err) => {
        console.error("[session] host connection error", { peer: conn.peer, error: err });
        this.setAlert("A guest connection encountered an issue.");
      });
    });

    peer.on("disconnected", () => {
      console.warn("[session] host peer disconnected");
    });

    peer.on("close", () => {
      console.warn("[session] host peer closed");
    });

    peer.on("error", (error) => {
      console.error("Peer error while hosting:", error);
      this.setAlert("Unable to start the session. Please try again.");
      this.resetInternalState(true);
    });
  };

  guestJoin = async (name: string, code: string): Promise<void> => {
    if (this.peer) {
      return;
    }
    console.log("[session] guestJoin invoked", { name, code });
    this.resetInternalState();
    this.setAlert("Connecting to host…");

    await this.ensureCatalogueLoaded();
    console.log("[session] catalogue ready for guest");

    const peer = new Peer(PEER_CONFIG);
    this.peer = peer;

    peer.on("open", (id) => {
      console.log("[session] guest peer open", { id, hostCode: code });
      const connection = peer.connect(code, { reliable: true });
      this.hostConnection = connection;

      connection.on("open", () => {
        console.log("[session] guest connected to host", { host: code });
        this.setAlert(null);
        this.sessionPhaseRef = "lobby";
        this.updateState({
          role: "guest",
          phase: "lobby",
          sessionCode: code,
          selfId: id,
        });
        connection.send({
          type: "join",
          name,
          peerId: id,
        });
      });

      connection.on("data", (payload: unknown) => {
        console.debug("[session] guest received data", { payload });
        this.handleGuestMessage(payload as GuestIncomingMessage);
      });

      connection.on("close", () => {
        if (this.sessionPhaseRef === "ended") {
          return;
        }

        this.setAlert("Lost connection to the host before the session finished.");
        this.resetInternalState(true);
      });

      connection.on("error", (err) => {
        console.error("[session] guest connection error", { error: err });
        this.setAlert("We lost connection to the host.");
      });
    });

    peer.on("disconnected", () => {
      console.warn("[session] guest peer disconnected");
    });

    peer.on("close", () => {
      console.warn("[session] guest peer closed");
    });

    peer.on("error", (error) => {
      console.error("Peer error while joining:", error);
      this.setAlert("Unable to connect. Double-check the session code.");
      this.resetInternalState(true);
    });
  };

  hostBeginSession = (): void => {
    if (this.sessionPhaseRef !== "lobby" || this.state.role !== "host") {
      return;
    }

    const durationSeconds = clampDuration(this.state.durationSeconds);
    const startedAt = Date.now();
    const endsAt = startedAt + durationSeconds * 1000;

    this.sessionPhaseRef = "active";
    this.sessionStartedAtRef = startedAt;
    this.sessionEndsAtRef = endsAt;
    this.sessionTimer && window.clearTimeout(this.sessionTimer);
    this.sessionTimer = window.setTimeout(() => {
      this.hostEndSession();
    }, durationSeconds * 1000);

    this.updateState({
      phase: "active",
      sessionStartedAt: startedAt,
      sessionEndsAt: endsAt,
      sessionEndedAt: null,
    });
    this.updateScoreboardState();
    this.broadcastParticipants();
    this.broadcastToConnections({
      type: "session-config",
      durationSeconds,
    });
    this.broadcastToConnections({
      type: "session-started",
      startedAt,
      endsAt,
      durationSeconds,
    });
  };

  hostEndSession = (): void => {
    if (this.state.role !== "host") {
      return;
    }
    if (this.sessionPhaseRef === "ended" || this.sessionPhaseRef === "setup") {
      return;
    }

    const endedAt = Date.now();
    const startedAt = this.sessionStartedAtRef ?? endedAt;

    this.sessionPhaseRef = "ended";
    this.sessionTimer && window.clearTimeout(this.sessionTimer);
    this.sessionTimer = null;
    this.sessionEndsAtRef = null;

    this.updateScoreboardState();

    const payloadScoreboard = this.state.scoreboard.map((entry) => cloneVoteSummary(entry));
    const participantSnapshot = this.getParticipantsSnapshot();

    this.broadcastToConnections({
      type: "session-ended",
      startedAt,
      endedAt,
      participants: participantSnapshot,
      scoreboard: payloadScoreboard,
    });

    this.updateState({
      phase: "ended",
      sessionEndedAt: endedAt,
      sessionStartedAt: startedAt,
      sessionEndsAt: null,
      scoreboard: payloadScoreboard,
    });

    this.clearTeardownTimer();
    this.teardownTimer = window.setTimeout(() => {
      this.teardownTimer = null;
      this.teardownPeer(true);
    }, 2000);
  };

  submitVote = (movie: MovieSummary, choice: VoteChoice): void => {
    if (!movie || !movie.id) {
      return;
    }
    if (!this.state.selfId) {
      return;
    }

    const movieId = String(movie.id);
    this.catalogueMap.set(movieId, movie);

    if (this.state.role === "host") {
      this.recordVote(this.state.selfId, movieId, choice);
      return;
    }

    if (!this.hostConnection || !this.hostConnection.open) {
      return;
    }

    this.hostConnection.send({
      type: "vote",
      movieId,
      choice,
      voterId: this.state.selfId,
    });
  };

  reset = (message?: string): void => {
    this.resetInternalState();
    if (message) {
      this.setAlert(message);
    } else {
      this.setAlert(null);
    }
  };

  private handleHostMessage(conn: DataConnection, message: HostIncomingMessage) {
    if (!message || typeof message !== "object") {
      return;
    }

    if (message.type === "join") {
      if (this.sessionPhaseRef === "active" || this.sessionPhaseRef === "ended") {
        if (conn.open) {
          conn.send({ type: "session-locked", phase: this.sessionPhaseRef as "active" | "ended" });
        }
        conn.close();
        return;
      }

      const peerId = message.peerId || conn.peer;
      const name = (message.name || "Guest").trim() || "Guest";
      this.participantsMap.set(peerId, { id: peerId, name, role: "guest" });
      this.syncParticipants();
      this.broadcastParticipants();
      if (conn.open) {
        conn.send({
          type: "session-config",
          durationSeconds: this.state.durationSeconds,
        });
      }
      return;
    }

    if (message.type === "vote") {
      if (!message.movieId || (message.choice !== "yes" && message.choice !== "no")) {
        return;
      }
      const voterId = message.voterId || conn.peer;
      this.recordVote(voterId, message.movieId, message.choice);
    }
  }

  private handleGuestMessage(message: GuestIncomingMessage) {
    if (!message || typeof message !== "object") {
      return;
    }

    if (message.type === "participants") {
      this.participantsMap = new Map(message.participants.map((participant) => [participant.id, participant]));
      this.syncParticipants();
      return;
    }

    if (message.type === "session-config") {
      this.updateState({ durationSeconds: clampDuration(message.durationSeconds) });
      return;
    }

    if (message.type === "session-started") {
      this.sessionPhaseRef = "active";
      this.sessionStartedAtRef = message.startedAt;
      this.sessionEndsAtRef = message.endsAt;
      this.updateState({
        phase: "active",
        sessionStartedAt: message.startedAt,
        sessionEndsAt: message.endsAt,
        sessionEndedAt: null,
        durationSeconds: clampDuration(message.durationSeconds),
      });
      return;
    }

    if (message.type === "session-ended") {
      this.sessionPhaseRef = "ended";
      this.sessionEndsAtRef = null;
      this.sessionTimer && window.clearTimeout(this.sessionTimer);
      this.sessionTimer = null;
      this.participantsMap = new Map(message.participants.map((participant) => [participant.id, participant]));
      this.updateState({
        phase: "ended",
        sessionStartedAt: message.startedAt ?? null,
        sessionEndedAt: message.endedAt,
        sessionEndsAt: null,
        participants: this.getParticipantsSnapshot(),
        scoreboard: message.scoreboard.map((item) => cloneVoteSummary(item)),
      });
      this.teardownPeer(true);
      return;
    }

    if (message.type === "session-locked") {
      this.setAlert("That session has already started or finished.");
      this.resetInternalState(true);
    }
  }

  private recordVote(voterId: string, rawMovieId: string, choice: VoteChoice) {
    const movieId = String(rawMovieId);
    const movie =
      this.catalogueMap.get(movieId) ||
      this.state.catalogue.find((item) => String(item.id) === movieId) || {
        id: movieId,
        title: movieId,
      };
    this.catalogueMap.set(movieId, movie);

    const record =
      this.scoreboardMap.get(movieId) ||
      (() => {
        const entry: InternalVoteRecord = {
          movie,
          votes: {},
        };
        this.scoreboardMap.set(movieId, entry);
        return entry;
      })();

    record.votes[voterId] = choice;
    this.updateScoreboardState();
  }

  private updateScoreboardState() {
    const participantCount = this.state.participants.length || this.participantsMap.size;
    const participantNameLookup = new Map<string, string>();
    this.participantsMap.forEach((participant, id) => {
      participantNameLookup.set(id, participant.name);
    });

    const scoreboard: VoteSummary[] = Array.from(this.scoreboardMap.values()).map((entry) => {
      const votes = entry.votes;
      let yes = 0;
      let no = 0;
      const yesVoters: string[] = [];

      Object.entries(votes).forEach(([id, choice]) => {
        if (choice === "yes") {
          yes += 1;
          yesVoters.push(participantNameLookup.get(id) ?? `Player ${id.slice(0, 6)}`);
        } else if (choice === "no") {
          no += 1;
        }
      });

      const totalVotes = yes + no;
      const unanimous = yes > 0 && totalVotes === participantCount && yes === participantCount;

      return {
        movie: { ...entry.movie },
        yes,
        no,
        votes: { ...votes },
        unanimous,
        yesVoters,
      };
    });

    scoreboard.sort((a, b) => {
      if (b.yes !== a.yes) return b.yes - a.yes;
      if (a.no !== b.no) return a.no - b.no;
      return a.movie.title.localeCompare(b.movie.title);
    });

    this.updateState({ scoreboard });
  }

  private broadcastParticipants() {
    const participants = this.getParticipantsSnapshot();
    this.broadcastToConnections({
      type: "participants",
      participants,
    });
  }

  private broadcastToConnections(payload: unknown) {
    this.connections.forEach((conn) => {
      if (conn.open) {
        conn.send(payload);
      }
    });
  }

  private async ensureCatalogueLoaded(): Promise<MovieSummary[]> {
    if (this.catalogueCache.length) {
      console.debug("[session] catalogue from cache", { items: this.catalogueCache.length });
      return this.catalogueCache;
    }

    if (!this.cataloguePromise) {
      console.log("[session] fetching catalogue", { url: DEFAULT_CATALOGUE_URL });
      this.cataloguePromise = fetchCatalogue(DEFAULT_CATALOGUE_URL)
        .then((items) => {
          this.catalogueCache = items;
          this.catalogueMap = new Map(items.map((item) => [String(item.id ?? item.title), item]));
          this.prefetchPosters(items);
          this.updateState({ catalogue: items.map((item) => ({ ...item })) });
          return items;
        })
        .catch((error) => {
          console.error("Catalogue load failed:", error);
          this.setAlert("Unable to load catalogue. Ensure catalogue.json is available.");
          this.catalogueCache = [];
          this.catalogueMap.clear();
          this.updateState({ catalogue: [] });
          return [];
        })
        .finally(() => {
          this.cataloguePromise = null;
        });
    }

    return this.cataloguePromise;
  }

  private prefetchPosters(items: MovieSummary[]) {
    if (typeof window === "undefined" || typeof Image === "undefined") {
      return;
    }

    const seen = new Set<string>();
    items.slice(0, POSTER_PREFETCH_LIMIT).forEach((item) => {
      const url = getPosterUrl(item);
      if (!url || seen.has(url)) {
        return;
      }
      seen.add(url);
      const img = new Image();
      img.decoding = "async";
      img.src = url;
    });
  }

  private syncParticipants() {
    const snapshot = this.getParticipantsSnapshot();
    const hostEntry = snapshot.find((participant) => participant.role === "host");
    this.updateState({
      participants: snapshot,
      hostName: hostEntry?.name ?? "",
    });
    this.updateScoreboardState();
  }

  private getParticipantsSnapshot(): Participant[] {
    return Array.from(this.participantsMap.values()).sort((a, b) => {
      if (a.role === "host" && b.role !== "host") return -1;
      if (b.role === "host" && a.role !== "host") return 1;
      return a.name.localeCompare(b.name);
    });
  }

  private removeParticipant(peerId: string) {
    if (this.sessionPhaseRef === "ended") {
      return;
    }
    if (this.participantsMap.delete(peerId)) {
      this.syncParticipants();
      this.updateScoreboardState();
    }
  }

  private resetInternalState(skipEmit = false) {
    this.clearTeardownTimer();
    this.teardownPeer();
    this.scoreboardMap.clear();
    this.participantsMap.clear();
    this.sessionPhaseRef = "setup";
    this.sessionStartedAtRef = null;
    this.sessionEndsAtRef = null;

    this.state = {
      role: null,
      phase: "setup",
      sessionCode: "",
      durationSeconds: HOST_DEFAULT_SESSION_SECONDS,
      participants: [],
      hostName: "",
      selfId: "",
      sessionStartedAt: null,
      sessionEndsAt: null,
      sessionEndedAt: null,
      catalogue: this.catalogueCache.map((item) => ({ ...item })),
      scoreboard: [],
    };

    if (!skipEmit) {
      this.emitState();
    }
  }

  private teardownPeer(preserveParticipants = false) {
    this.clearTeardownTimer();
    if (this.sessionTimer) {
      window.clearTimeout(this.sessionTimer);
      this.sessionTimer = null;
    }

    this.connections.forEach((conn) => {
      try {
        conn.close();
      } catch {
        // ignore close errors
      }
    });
    this.connections = [];

    if (this.hostConnection) {
      try {
        this.hostConnection.close();
      } catch {
        // ignore close errors
      }
      this.hostConnection = null;
    }

    if (this.peer) {
      this.peer.destroy();
      this.peer = null;
    }

    if (!preserveParticipants) {
      this.participantsMap.clear();
    }
  }

  private updateState(partial: Partial<SessionState>) {
    this.state = {
      ...this.state,
      ...partial,
      participants: partial.participants ?? this.state.participants,
      catalogue: partial.catalogue ?? this.state.catalogue,
      scoreboard: partial.scoreboard ?? this.state.scoreboard,
    };
    this.emitState();
  }

  private emitState() {
    const snapshot = cloneState(this.state);
    this.listeners.forEach((listener) => {
      listener({ type: "state", state: snapshot });
    });
  }

  private clearTeardownTimer() {
    if (this.teardownTimer != null) {
      window.clearTimeout(this.teardownTimer);
      this.teardownTimer = null;
    }
  }

  private setAlert(message: string | null) {
    this.alert = message;
    this.listeners.forEach((listener) => listener({ type: "alert", message }));
  }

  private generateSessionCode(): string {
    const words = [
      "maple",
      "cedar",
      "ember",
      "lumen",
      "sage",
      "aurora",
      "quartz",
      "onyx",
      "arbor",
      "pixel",
      "nova",
      "zephyr",
      "marble",
      "orbit",
      "breeze",
    ];
    const word = words[Math.floor(Math.random() * words.length)];
    const suffix = Math.floor(Math.random() * 900 + 1000);
    return `${word}${suffix}`;
  }
}

const sessionManager = new SessionManager();

export default sessionManager;
