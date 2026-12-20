import fs from "node:fs/promises";
const now = new Date().toISOString();
// Original fictional metadata: safe to redistribute, no provider key needed.
const providers = [
  { id: "203", name: "Netflix" },
  { id: "26", name: "Prime Video" },
  { id: "372", name: "Disney+" },
  { id: "371", name: "Apple TV+" },
];
const movies = [
  "The Midnight Tram",
  "A Summer in Orbit",
  "The Last Bookshop",
  "Sunday at the Observatory",
].map((title, i) => ({
  id: `demo-${i}`,
  title,
  year: 2026,
  runtimeMin: 90 + i * 5,
  overview:
    "A fictional film used to try out the room and voting experience. This is demonstration data, not a real streaming listing.",
  posterUrl: null,
  genreNames: ["Adventure"],
  userRating: 7 + i / 10,
  availability: {
    GB: providers.map((p) => p.id),
    AR: providers.map((p) => p.id),
    US: providers.map((p) => p.id),
  },
  collections: {
    GB: ["popular", "recent"],
    AR: ["popular", "recent"],
    US: ["popular", "recent"],
  },
}));
await fs.writeFile(
  new URL("../multiplayer-session-app/public/catalogue.json", import.meta.url),
  JSON.stringify({
    schemaVersion: 2,
    provider: "demo",
    generatedAt: now,
    version: "demo",
    regions: [
      { code: "GB", name: "United Kingdom", enabled: true, providers },
      { code: "AR", name: "Argentina", enabled: true, providers },
      { code: "US", name: "United States", enabled: true, providers },
    ],
    movies,
  }),
);
console.log(
  "Wrote fictional demo catalogue. Do not deploy it as real movie data.",
);
