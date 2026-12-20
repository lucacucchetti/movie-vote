import { Catalogue, MovieSummary } from "../types";
export const movie = (id: string): MovieSummary => ({
  id,
  title: `Film ${id}`,
  availability: { GB: ["203"], AR: ["26"] },
  collections: { GB: ["popular"], AR: ["recent"] },
  posterUrl: null,
});
export const catalogue = (): Catalogue => ({
  schemaVersion: 2,
  version: "test",
  generatedAt: new Date().toISOString(),
  regions: [
    {
      code: "GB",
      name: "United Kingdom",
      enabled: true,
      providers: [{ id: "203", name: "Netflix" }],
    },
    {
      code: "AR",
      name: "Argentina",
      enabled: true,
      providers: [{ id: "26", name: "Prime Video" }],
    },
  ],
  movies: [movie("one"), movie("two")],
});
export const options = {
  region: "GB",
  providers: ["203"],
  collection: "popular" as const,
};
