import { beforeEach, afterEach, describe, expect, it, vi } from "vitest";
import { catalogue, options } from "../../test/fixtures";
const network = vi.hoisted(() => {
  class Events {
    handlers = new Map<string, ((...args: any[]) => void)[]>();
    on(name: string, fn: (...args: any[]) => void) {
      this.handlers.set(name, [...(this.handlers.get(name) ?? []), fn]);
      return this;
    }
    emit(name: string, ...args: any[]) {
      this.handlers.get(name)?.forEach((fn) => fn(...args));
    }
  }
  class Connection extends Events {
    open = true;
    other!: Connection;
    constructor(public peer: string) {
      super();
    }
    send(data: unknown) {
      const target = this.other;
      queueMicrotask(() => {
        if (target.open) target.emit("data", structuredClone(data));
      });
    }
    close() {
      if (!this.open) return;
      this.open = false;
      this.emit("close");
      if (this.other.open) {
        this.other.open = false;
        this.other.emit("close");
      }
    }
  }
  const peers = new Map<string, Peer>();
  let seq = 0;
  class Peer extends Events {
    id: string;
    destroyed = false;
    links: Connection[] = [];
    constructor(id: unknown) {
      super();
      this.id = typeof id === "string" ? id : `guest-${++seq}`;
      peers.set(this.id, this);
      queueMicrotask(() => {
        if (!this.destroyed) this.emit("open", this.id);
      });
    }
    connect(id: string) {
      const remote = peers.get(id),
        local = new Connection(id),
        other = new Connection(this.id);
      local.other = other;
      other.other = local;
      this.links.push(local);
      remote?.links.push(other);
      queueMicrotask(() => {
        if (!remote) {
          this.emit("error", new Error("missing"));
          return;
        }
        remote.emit("connection", other);
        queueMicrotask(() => {
          other.emit("open");
          local.emit("open");
        });
      });
      return local;
    }
    reconnect() {}
    destroy() {
      this.destroyed = true;
      peers.delete(this.id);
      this.links.forEach((c) => c.close());
    }
  }
  return { Peer, peers };
});
vi.mock("peerjs", () => ({ default: network.Peer }));
vi.mock("../analytics", () => ({
  track: vi.fn(),
  usageConfigured: true,
  usageEnabled: () => true,
  isTesting: () => false,
}));
import { track } from "../analytics";
import { SessionManager } from "./SessionManager";
const flush = async () => {
  for (let i = 0; i < 30; i++) await Promise.resolve();
};
let host: SessionManager, guest: SessionManager;
beforeEach(() => {
  vi.clearAllMocks();
  vi.useFakeTimers();
  host = new SessionManager();
  guest = new SessionManager();
});
afterEach(() => {
  host.reset();
  guest.reset();
  network.peers.clear();
  vi.useRealTimers();
});
async function room() {
  host.hostCreateLobby("Host", 120, catalogue(), options);
  await flush();
  guest.guestJoin("Guest", host.getState().sessionCode);
  await flush();
}
describe("room protocol", () => {
  it("shares an identical host-selected deck, joins without fetching a catalogue, and delivers results to both people", async () => {
    await room();
    expect(host.getState().participants).toHaveLength(2);
    expect(host.getState().participants.every((p) => p.ready)).toBe(true);
    expect(guest.getState().catalogue).toEqual(host.getState().catalogue);
    host.hostBeginSession();
    await flush();
    const m = host.getState().catalogue[0];
    host.submitVote(m, "yes");
    guest.submitVote(m, "yes");
    await flush();
    host.hostEndSession();
    await flush();
    expect(host.getState().scoreboard[0].yes).toBe(2);
    expect(guest.getState().scoreboard).toEqual(host.getState().scoreboard);
    expect(guest.getState().phase).toBe("ended");
    expect(guest.getState().scoreboard[0].unanimous).toBe(true);
  });
  it("requires another participant and rejects votes before start or after finish", async () => {
    host.hostCreateLobby("Host", 120, catalogue(), options);
    await flush();
    host.hostBeginSession();
    expect(host.getState().phase).toBe("lobby");
    expect(host.submitVote(host.getState().catalogue[0], "yes")).toBe(false);
    guest.guestJoin("Guest", host.getState().sessionCode);
    await flush();
    host.hostBeginSession();
    await flush();
    host.hostEndSession();
    await flush();
    expect(host.submitVote(host.getState().catalogue[0], "yes")).toBe(false);
    expect(host.getState().scoreboard).toEqual([]);
  });
  it("binds a vote to its connection and ignores unknown movie IDs", async () => {
    await room();
    host.hostBeginSession();
    await flush();
    const g = network.peers.get(guest.getState().selfId)!;
    g.links[0].send({
      protocol: 2,
      type: "vote",
      movieId: "nonexistent",
      choice: "yes",
    });
    g.links[0].send({
      protocol: 2,
      type: "vote",
      movieId: host.getState().catalogue[0].id,
      choice: "yes",
      voterId: host.getState().selfId,
    });
    await flush();
    host.hostEndSession();
    await flush();
    expect(host.getState().scoreboard).toHaveLength(1);
    expect(host.getState().scoreboard[0].yesVoters).toEqual(["Guest"]);
  });
  it("does not manufacture a unanimous result when a participant disconnects", async () => {
    await room();
    host.hostBeginSession();
    await flush();
    host.submitVote(host.getState().catalogue[0], "yes");
    guest.reset();
    await flush();
    expect(host.getState().participants).toHaveLength(2);
    host.hostEndSession();
    expect(host.getState().scoreboard[0].unanimous).toBe(false);
  });
  it("finishes automatically once everyone votes through the deck", async () => {
    await room();
    host.hostBeginSession();
    await flush();
    for (const m of host.getState().catalogue) {
      host.submitVote(m, "yes");
      guest.submitVote(m, "no");
      await flush();
    }
    expect(host.getState().phase).toBe("ended");
    expect(guest.getState().phase).toBe("ended");
    expect(
      guest.getState().scoreboard.every((v) => v.yes === 1 && v.no === 1),
    ).toBe(true);
  });
  it("finishes on the timer and rejects late joiners", async () => {
    await room();
    host.hostBeginSession();
    await flush();
    const late = new SessionManager();
    late.guestJoin("Late", host.getState().sessionCode);
    await flush();
    expect(late.getState().phase).toBe("setup");
    expect(late.getAlert()).toContain("started");
    await vi.advanceTimersByTimeAsync(120000);
    await flush();
    expect(guest.getState().phase).toBe("ended");
    late.reset();
  });
  it("returns to setup with an actionable error when a room is missing", async () => {
    guest.guestJoin("Guest", "missing1234");
    await flush();
    expect(guest.getState().busy).toBe(false);
    expect(guest.getAlert()).toContain("Check the code");
  });
  it("notifies a guest if the host leaves during voting", async () => {
    await room();
    host.hostBeginSession();
    await flush();
    host.reset();
    await flush();
    expect(guest.getState().phase).toBe("setup");
    expect(guest.getAlert()).toContain("host disconnected");
  });
});

it("counts one successful night even if guest and host both open the winner", async () => {
  await room();
  host.hostBeginSession();
  await flush();
  const movie = host.getState().catalogue[0];
  host.submitVote(movie, "yes");
  guest.submitVote(movie, "yes");
  await flush();
  host.hostEndSession();
  await flush();
  expect(track).not.toHaveBeenCalledWith("movie-night");
  guest.watchOpened();
  await flush();
  expect(track).toHaveBeenCalledWith("movie-night");
  host.watchOpened();
  expect(
    vi.mocked(track).mock.calls.filter(([e]) => e === "movie-night"),
  ).toHaveLength(1);
  expect(network.peers.size).toBe(0);
});
it("bounds the click window and keeps later clicks separate", async () => {
  await room();
  host.hostBeginSession();
  await flush();
  const movie = host.getState().catalogue[0];
  host.submitVote(movie, "yes");
  guest.submitVote(movie, "yes");
  await flush();
  host.hostEndSession();
  await flush();
  await vi.advanceTimersByTimeAsync(121000);
  expect(network.peers.size).toBe(0);
  host.watchOpened();
  expect(track).toHaveBeenCalledWith("watch-click");
  expect(track).not.toHaveBeenCalledWith("movie-night");
});
it("counts first readiness once and distinguishes host exits from completed rounds", async () => {
  await room();
  guest.reset();
  await flush();
  guest.guestJoin("Again", host.getState().sessionCode);
  await flush();
  host.hostBeginSession();
  host.recordExit();
  host.reset();
  const events = vi.mocked(track).mock.calls.map(([e]) => e);
  expect(events.filter((e) => e === "first-guest")).toHaveLength(1);
  expect(events.filter((e) => e === "session-abandoned")).toHaveLength(1);
  expect(events).not.toContain("session-completed");
});
