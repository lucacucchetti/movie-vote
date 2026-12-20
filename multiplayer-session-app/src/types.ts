export type Role = "host" | "guest";

export type SessionPhase = "setup" | "lobby" | "active" | "ended";

export type VoteChoice = "yes" | "no";

export interface Participant {
  id: string;
  name: string;
  role: Role;
}

export interface MovieSummary {
  id: string;
  imdbId?: string | null;
  tmdbId?: string | null;
  title: string;
  year?: number | null;
  runtimeMin?: number | null;
  overview?: string | null;
  tagline?: string | null;
  genres?: string[] | null;
  posterUrl?: string | null;
  poster?: string | null;
  backdropUrl?: string | null;
  backdrop?: string | null;
  userRating?: number | null;
  criticScore?: number | null;
  sources?: string[] | null;
  [key: string]: unknown;
}

export interface VoteSummary {
  movie: MovieSummary;
  yes: number;
  no: number;
  votes: Record<string, VoteChoice>;
  unanimous: boolean;
  yesVoters: string[];
}

export interface SessionState {
  role: Role | null;
  phase: SessionPhase;
  sessionCode: string;
  durationSeconds: number;
  participants: Participant[];
  hostName: string;
  selfId: string;
  sessionStartedAt: number | null;
  sessionEndsAt: number | null;
  sessionEndedAt: number | null;
  catalogue: MovieSummary[];
  scoreboard: VoteSummary[];
}

export type SessionEvent =
  | { type: "state"; state: SessionState }
  | { type: "alert"; message: string | null };
