import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import {
  buildStreamingCatalogue,
  normalizeStreamingTitle,
  mergeStreamingTitle,
} from "./buildStreamingCatalogue.js";
const services = ["netflix", "prime", "disney", "apple"];
const show = (id, country = "gb", service = "netflix") => ({
  id: String(id),
  showType: "movie",
  title: `Film ${id}`,
  overview: "Fictional test film",
  releaseYear: 2026,
  rating: 75,
  imageSet: { verticalPoster: { w360: "https://example.com/poster.jpg" } },
  streamingOptions: {
    [country]: [{ type: "subscription", service: { id: service } }],
  },
});
test("normalizes only valid subscriptions in the selected country", () => {
  const s = show(1);
  s.streamingOptions.gb.push(
    { type: "rent", service: { id: "prime" } },
    { type: "subscription", service: { id: "apple" }, expiresOn: 1 },
    { type: "subscription", service: { id: "unknown" } },
  );
  const movie = normalizeStreamingTitle(s, "GB", "popular", services);
  assert.deepEqual(movie.availability, { GB: ["netflix"] });
  assert.equal(movie.userRating, 7.5);
  assert.equal(normalizeStreamingTitle(s, "AR", "popular", services), null);
  assert.equal(
    normalizeStreamingTitle(
      { ...s, showType: "series" },
      "GB",
      "popular",
      services,
    ),
    null,
  );
});
test("merges regional availability and discovery collections without duplicates", () => {
  const a = normalizeStreamingTitle(show(1), "GB", "popular", services);
  mergeStreamingTitle(
    a,
    normalizeStreamingTitle(show(1, "ar", "prime"), "AR", "recent", services),
  );
  mergeStreamingTitle(
    a,
    normalizeStreamingTitle(show(1), "GB", "recent", services),
  );
  assert.deepEqual(a.availability, { GB: ["netflix"], AR: ["prime"] });
  assert.deepEqual(a.collections.GB, ["popular", "recent"]);
});
const fixture = async (t) => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), "movie-vote-test-"));
  t.after(() => fs.rm(dir, { recursive: true, force: true }));
  return {
    output: path.join(dir, "catalogue.json"),
    budgetPath: path.join(dir, "budget.json"),
    apiKey: "fictional-test-key",
    wait: async () => {},
  };
};
test("builds all three regions within the budget, preserving subscription filters", async (t) => {
  const args = await fixture(t);
  const requests = [];
  args.fetchImpl = async (url, options) => {
    assert.equal(options.headers["X-API-Key"], "fictional-test-key");
    assert.ok(!url.href.includes("fictional-test-key"));
    requests.push(url);
    if (url.pathname.endsWith("/countries"))
      return {
        ok: true,
        json: async () =>
          Object.fromEntries(
            ["gb", "ar", "us"].map((c) => [
              c,
              {
                services: services.map((id) => ({
                  id,
                  name: id,
                  streamingOptionTypes: { subscription: true },
                })),
              },
            ]),
          ),
      };
    const country = url.searchParams.get("country");
    const [service, type] = url.searchParams.get("catalogs").split(".");
    assert.equal(type, "subscription");
    return {
      ok: true,
      json: async () => ({
        hasMore: false,
        shows: Array.from({ length: 30 }, (_, i) =>
          show(`${service}-${i}`, country, service),
        ),
      }),
    };
  };
  const result = await buildStreamingCatalogue(args);
  assert.equal(requests.length, 25);
  assert.equal(result.movies.length, 120);
  assert.equal(result.provider, "movieofthenight");
  assert.equal(result.regions.find((r) => r.code === "AR").enabled, true);
  assert.deepEqual(Object.keys(result.movies[0].availability), [
    "GB",
    "AR",
    "US",
  ]);
  assert.equal(JSON.parse(await fs.readFile(args.budgetPath)).length, 25);
  assert.deepEqual(JSON.parse(await fs.readFile(args.output)), result);
});
test("local quota guard and failed API calls leave the existing catalog intact", async (t) => {
  const args = await fixture(t);
  await fs.writeFile(args.output, "previous catalog");
  await fs.writeFile(
    args.budgetPath,
    JSON.stringify(Array(550).fill(Date.now())),
  );
  let calls = 0;
  args.fetchImpl = async () => {
    calls++;
    return { ok: false, status: 401 };
  };
  await assert.rejects(buildStreamingCatalogue(args), /budget is low/);
  assert.equal(calls, 0);
  await fs.writeFile(args.budgetPath, "[]");
  await assert.rejects(buildStreamingCatalogue(args), /HTTP 401/);
  assert.equal(calls, 1);
  assert.equal(await fs.readFile(args.output, "utf8"), "previous catalog");
  assert.equal(JSON.parse(await fs.readFile(args.budgetPath)).length, 1);
});
