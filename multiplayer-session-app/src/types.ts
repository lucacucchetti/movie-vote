export type Role = "host" | "guest";
export type SessionPhase = "setup" | "lobby" | "active" | "ended";
export type VoteChoice = "yes" | "no";
export type Collection = "popular" | "recent";
export interface Participant {
  id: string;
  name: string;
  role: Role;
  connected: boolean;
  ready: boolean;
  done: boolean;
}
export interface MovieSummary {
  id: string;
  title: string;
  year?: number | null;
  runtimeMin?: number | null;
  overview?: string | null;
  posterUrl?: string | null;
  genreNames?: string[];
  userRating?: number | null;
  criticScore?: number | null;
  availability: Record<string, string[]>;
  collections: Record<string, Collection[]>;
  offers?: Record<string, Record<string, { link?: string; expires?: number }>>;
  availableOn?: string[];
  imdbId?: string | null;
  tmdbId?: string | number | null;
}
export interface Provider {
  id: string;
  name: string;
}
export interface Catalogue {
  provider?: "watchmode" | "movieofthenight" | "demo";
  schemaVersion: 2;
  generatedAt: string;
  version: string;
  regions: {
    code: string;
    name: string;
    enabled: boolean;
    providers: Provider[];
  }[];
  movies: MovieSummary[];
}
export interface RoomOptions {
  region: string;
  providers: string[];
  collection: Collection;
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
  busy: boolean;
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
  options: RoomOptions | null;
  catalogueVersion: string;
  catalogueProvider?: Catalogue["provider"];
}
export type SessionEvent =
  | { type: "state"; state: SessionState }
  | { type: "alert"; message: string | null };
