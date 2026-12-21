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
test("counts a retry against the budget and preserves subscription filters for all core regions", async (t) => {
  const args = await fixture(t);
  const requests = [];
  args.fetchImpl = async (url, options) => {
    assert.equal(options.headers["X-API-Key"], "fictional-test-key");
    assert.ok(!url.href.includes("fictional-test-key"));
    requests.push(url);
    if (requests.length === 2) throw new TypeError("transient network error");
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
  assert.equal(requests.length, 26);
  assert.equal(result.movies.length, 120);
  assert.equal(result.provider, "movieofthenight");
  assert.equal(result.regions.find((r) => r.code === "AR").enabled, true);
  assert.deepEqual(Object.keys(result.movies[0].availability), [
    "AR",
    "GB",
    "US",
  ]);
  assert.equal(JSON.parse(await fs.readFile(args.budgetPath)).length, 26);
  assert.deepEqual(JSON.parse(await fs.readFile(args.output)), result);
});
test("local quota guard and failed API calls leave the existing catalog intact", async (t) => {
  const args = await fixture(t);
  await fs.writeFile(args.output, "previous catalog");
  await fs.writeFile(
    args.budgetPath,
    JSON.stringify(Array(701).fill(Date.now())),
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

test("wide refresh budgets one page per additional subscription and keeps local links", async (t) => {
  const args = await fixture(t);
  const calls = [];
  args.fetchImpl = async (url) => {
    const params = url.searchParams;
    if (url.pathname.endsWith("/countries"))
      return Response.json(
        Object.fromEntries(
          ["gb", "ar", "us", "sk", "es"].map((code) => [
            code,
            {
              name: code === "sk" ? "Slovakia" : "Spain",
              services: services.map((id) => ({
                id,
                name: id,
                streamingOptionTypes: {
                  subscription: code !== "sk" || id === "netflix",
                },
              })),
            },
          ]),
        ),
      );
    const country = params.get("country"),
      id = params.get("catalogs").split(".")[0];
    calls.push(country);
    const page = params.has("cursor") ? 1 : 0;
    return Response.json({
      shows: Array.from({ length: 20 }, (_, i) => {
        const item = show(id + page + "-" + i, country, id);
        item.streamingOptions[country][0].link =
          "https://example.com/" + country;
        item.releaseYear = new Date().getUTCFullYear() - (i % 2 ? 0 : 5);
        return item;
      }),
      hasMore: true,
      nextCursor: "page" + (page + 1),
    });
  };
  const c = await buildStreamingCatalogue(args);
  assert.equal(calls.filter((code) => code === "es").length, 4);
  assert.equal(calls.filter((code) => code === "sk").length, 1);
  assert.equal(calls.filter((code) => code === "gb").length, 16);
  assert.equal(c.regions.find((r) => r.code === "SK").providers.length, 1);
  assert.equal(
    c.movies.filter((m) => m.collections.SK?.includes("recent")).length,
    10,
  );
  const title = c.movies.find((m) => m.availability.SK);
  assert.equal(title.offers.SK.netflix.link, "https://example.com/sk");
  assert.equal(title.offers.ES.netflix.link, "https://example.com/es");
});
test("provider usage outside this builder can veto a refresh before discovery", async (t) => {
  const args = await fixture(t);
  let attempts = 0;
  args.fetchImpl = async () => {
    attempts++;
    return Response.json(
      {},
      { headers: { "x-quota-granted": "1000", "x-quota-used": "950" } },
    );
  };
  await assert.rejects(buildStreamingCatalogue(args), /provider quota/);
  assert.equal(attempts, 1);
});
