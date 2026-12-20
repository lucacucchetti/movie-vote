import fs from "node:fs/promises";
import { validateCatalogue } from "../catalogue-builder/buildCatalogue.js";
const c = JSON.parse(await fs.readFile(process.argv[2], "utf8"));
if (c.provider === "demo" || c.version === "demo")
  throw new Error("Refusing to publish fictional demo data");
const age = Date.now() - Date.parse(c.generatedAt);
if (!Number.isFinite(age) || age > 30 * 86400000 || age < -86400000)
  throw new Error("Catalogue date is invalid or expired");
validateCatalogue(c);
console.log(`Validated ${c.movies.length} movies`);
