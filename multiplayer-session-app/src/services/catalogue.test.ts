import { describe, expect, it, vi, afterEach } from "vitest";
import { parseCatalogue, selectMovies, shuffleDeck } from "./catalogue";
import { catalogue, options } from "../test/fixtures";
afterEach(() => vi.useRealTimers());
describe("regional catalogue", () => {
  it("includes only subscription services in the selected country", () => {
    const c = catalogue();
    expect(selectMovies(c, options)).toHaveLength(2);
    expect(selectMovies(c, { ...options, region: "AR" })).toEqual([]);
    expect(
      selectMovies(c, {
        region: "AR",
        providers: ["26"],
        collection: "recent",
      })[0].availableOn,
    ).toEqual(["Prime Video"]);
  });
  it("does not invent data for unavailable countries or empty service selections", () => {
    const c = catalogue();
    c.regions[1].enabled = false;
    expect(
      selectMovies(c, {
        ...options,
        region: "AR",
        providers: ["26"],
        collection: "recent",
      }),
    ).toEqual([]);
    expect(selectMovies(c, { ...options, providers: [] })).toEqual([]);
  });
  it("rejects old formats and data cached beyond the allowed lifetime", () => {
    expect(() => parseCatalogue([])).toThrow();
    const c = catalogue();
    c.generatedAt = new Date(Date.now() - 31 * 86400000).toISOString();
    expect(() => parseCatalogue(c)).toThrow("refresh");
  });
  it("shuffles without losing or mutating movies", () => {
    const c = catalogue(),
      original = structuredClone(c.movies);
    expect(
      shuffleDeck(c.movies)
        .map((m) => m.id)
        .sort(),
    ).toEqual(c.movies.map((m) => m.id).sort());
    expect(c.movies).toEqual(original);
  });
});

it("rejects malformed availability and region metadata before rendering", () => {
  const base = {
    schemaVersion: 2,
    generatedAt: new Date().toISOString(),
    version: "test",
    regions: [{ code: "GB", name: "UK", enabled: true, providers: [] }],
    movies: [
      {
        id: "one",
        title: "Film",
        availability: { GB: null },
        collections: { GB: ["popular"] },
      },
    ],
  };
  expect(() => parseCatalogue(base)).toThrow();
  expect(() =>
    parseCatalogue({ ...base, movies: [], regions: [null] }),
  ).toThrow();
});
