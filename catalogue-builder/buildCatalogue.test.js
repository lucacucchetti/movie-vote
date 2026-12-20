import { test } from "node:test";
import assert from "node:assert/strict";
import { normalizeTitle, validateCatalogue } from "./buildCatalogue.js";
test("availability only includes supported base subscriptions in requested countries", () => {
  const movie = normalizeTitle(
    {
      id: 1,
      title: "Example",
      sources: [
        { source_id: 203, region: "GB", type: "sub" },
        { source_id: 203, region: "GB", type: "sub" },
        { source_id: 26, region: "GB", type: "rent" },
        { source_id: 999, region: "GB", type: "sub" },
        { source_id: 372, region: "US", type: "sub" },
        { source_id: 371, region: "AR", type: "sub" },
      ],
    },
    ["GB", "US"],
    { GB: new Set(["popular", "recent"]), US: new Set(["popular"]) },
  );
  assert.deepEqual(movie.availability, { GB: ["203"], US: ["372"] });
  assert.deepEqual(movie.collections.GB, ["popular", "recent"]);
});
const valid = () => ({
  schemaVersion: 2,
  regions: [
    { code: "GB", enabled: true, providers: [{ id: "203", name: "Netflix" }] },
  ],
  movies: Array.from({ length: 30 }, (_, i) => ({
    id: String(i),
    title: "Film",
    overview: "Plot",
    posterUrl: "https://example.com/p.jpg",
    availability: { GB: ["203"] },
  })),
});
test("rejects partial regional catalogs before publication", () => {
  const c = valid();
  validateCatalogue(c);
  c.movies.pop();
  assert.throws(() => validateCatalogue(c), /Not enough/);
});
test("rejects duplicates and incomplete metadata", () => {
  const c = valid();
  c.movies[1].id = c.movies[0].id;
  assert.throws(() => validateCatalogue(c), /duplicate/);
  c.movies[1].id = "1";
  c.movies[1].posterUrl = null;
  assert.throws(() => validateCatalogue(c), /Invalid/);
});
