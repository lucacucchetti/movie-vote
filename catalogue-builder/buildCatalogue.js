// buildCatalogue.js
//
// Goal:
// - Build a balanced UK catalogue from popular favourites and recent releases.
// - Fetch title details and subscription availability from Watchmode.
// - Validate, dedupe, deterministically order, and atomically write the result.

import 'dotenv/config';
import fs from 'fs/promises';
import https from 'https';
import path from 'path';

// --- config ----------------------------------------------------

const API_KEY = process.env.WATCHMODE_API_KEY;
const REGION  = process.env.REGION || 'GB';
const API_BASE_URL = 'https://api.watchmode.com/v1';


const STREAMING_SOURCES = [
  { name: "Netflix",      id: 203 },
  { name: "Prime Video",  id: 26  },
  { name: "Disney+",      id: 372 },
  { name: "Apple TV+",    id: 371 },
];

const CURRENT_YEAR = new Date().getUTCFullYear();
const RECENT_START_YEAR = CURRENT_YEAR - 2;
const TODAY = new Date().toISOString().slice(0, 10).replaceAll('-', '');

const SELECTIONS = [
  {
    name: 'popular',
    limit: 8,
    params: {
      sort_by: 'popularity_desc',
      critic_score_low: '70',
      user_rating_low: '7',
    },
  },
  {
    name: 'recent',
    limit: 5,
    params: {
      sort_by: 'release_date_desc',
      release_date_start: `${RECENT_START_YEAR}0101`,
      release_date_end: TODAY,
      user_rating_low: '6.5',
    },
  },
];

const MINIMUM_CATALOGUE_SIZE = 20;
const MINIMUM_TITLES_PER_SERVICE = 4;

function parseOutputFile() {
  const outputIndex = process.argv.indexOf('--output');
  if (outputIndex === -1) {
    return process.env.OUTPUT_FILE || 'catalogue.json';
  }

  const output = process.argv[outputIndex + 1];
  if (!output) {
    throw new Error('Missing path after --output.');
  }
  return output;
}

const OUTPUT_FILE = parseOutputFile();

// --- helper utils ---------------------------------------------

async function fetchJson(endpoint, params = {}) {
  const url = new URL(`${API_BASE_URL}${endpoint}`);
  Object.entries(params).forEach(([key, value]) => {
    if (value !== undefined && value !== null && value !== '') {
      url.searchParams.set(key, String(value));
    }
  });

  return new Promise((resolve, reject) => {
    const request = https.get(url, { headers: { 'X-API-Key': API_KEY } }, (response) => {
      const chunks = [];
      response.on('data', (chunk) => chunks.push(chunk));
      response.on('end', () => {
        const status = response.statusCode || 0;
        if (status < 200 || status >= 300) {
          reject(new Error(`Watchmode request failed ${status} ${response.statusMessage || ''} for ${endpoint}`));
          return;
        }

        try {
          resolve(JSON.parse(Buffer.concat(chunks).toString('utf-8')));
        } catch (error) {
          reject(new Error(`Watchmode returned invalid JSON for ${endpoint}: ${error.message}`));
        }
      });
    });
    request.on('error', (error) => {
      reject(new Error(`Watchmode request failed for ${endpoint}: ${error.message}`));
    });
  });
}

function stableHash(value) {
  let hash = 2166136261;
  for (const character of value) {
    hash ^= character.codePointAt(0);
    hash = Math.imul(hash, 16777619);
  }
  return hash >>> 0;
}

function orderDeterministically(items) {
  return [...items].sort((left, right) => {
    return stableHash(String(left.id)) - stableHash(String(right.id));
  });
}

// --- Watchmode API calls --------------------------------------

async function getTitlesForSource(sourceId, selection) {
  const params = {
    source_ids: String(sourceId),
    regions: REGION,
    types: 'movie',
    source_types: 'sub',
    limit: String(selection.limit),
    ...selection.params,
  };

  const data = await fetchJson('/list-titles/', params);

  // data.titles should be an array of lightweight entries
  // Return as-is for now; we'll enrich later.
  return data.titles || [];
}

async function getDetailsForTitle(watchmodeId) {
  const details = await fetchJson(`/title/${watchmodeId}/details/`, {
    append_to_response: 'sources',
    regions: REGION,
  });

  const sources = Array.isArray(details.sources)
    ? details.sources
        .filter((source) => source.type === 'sub' && source.region === REGION)
        .map((source) => source.name)
    : [];

  // Normalize into the shape the frontend swipe card will need.
  // We'll keep only what we actually care about.
  return {
    id: details.id, // Watchmode's internal id
    imdbId: details.imdb_id || null,
    tmdbId: details.tmdb_id || null,

    title: details.title,
    year: details.year,
    runtimeMin: details.runtime_minutes || null,

    // Short description / blurb
    overview: details.plot_overview || details.plot || "",

    // Poster / image to show in card
    posterUrl: details.poster || details.poster_url || details.image_url || null,

    // Some kind of score for "quality" we can maybe display
    userRating: details.user_rating || null,         // e.g. audience score
    criticScore: details.critic_score || null,       // e.g. critic score
    genreNames: details.genre_names || details.genres || [],

    // Which services it seems to be on (based on /sources)
    availableOn: Array.from(new Set(sources)).sort(),
  };
}

function validateCatalogue(items) {
  const errors = [];
  const ids = new Set();

  if (items.length < MINIMUM_CATALOGUE_SIZE) {
    errors.push(`Expected at least ${MINIMUM_CATALOGUE_SIZE} titles, received ${items.length}.`);
  }

  items.forEach((item, index) => {
    const label = item.title || `item ${index + 1}`;
    if (item.id === undefined || item.id === null) errors.push(`${label}: missing id.`);
    if (!item.title) errors.push(`Item ${index + 1}: missing title.`);
    if (!item.posterUrl) errors.push(`${label}: missing poster URL.`);
    if (!item.overview) errors.push(`${label}: missing overview.`);
    if (ids.has(String(item.id))) errors.push(`${label}: duplicate id ${item.id}.`);
    ids.add(String(item.id));
  });

  STREAMING_SOURCES.forEach((service) => {
    const count = items.filter((item) => item.discoveredOn.includes(service.name)).length;
    if (count < MINIMUM_TITLES_PER_SERVICE) {
      errors.push(`${service.name}: expected at least ${MINIMUM_TITLES_PER_SERVICE} discovered titles, received ${count}.`);
    }
  });

  if (errors.length) {
    throw new Error(`Catalogue validation failed:\n- ${errors.join('\n- ')}`);
  }
}

async function writeJsonAtomically(file, value) {
  const resolved = path.resolve(file);
  const temporary = `${resolved}.tmp-${process.pid}`;
  await fs.mkdir(path.dirname(resolved), { recursive: true });
  await fs.writeFile(temporary, `${JSON.stringify(value, null, 2)}\n`, 'utf-8');
  await fs.rename(temporary, resolved);
}

// --- main orchestration ---------------------------------------

async function main() {
  if (!API_KEY) {
    console.error("ERROR: WATCHMODE_API_KEY missing. Add it to .env or env vars.");
    process.exit(1);
  }

  // Step 1. For each streaming platform, fetch popular and recent titles.
  const perServiceRaw = {};
  for (const svc of STREAMING_SOURCES) {
    perServiceRaw[svc.name] = [];
    for (const selection of SELECTIONS) {
      console.log(`Fetching ${selection.limit} ${selection.name} titles for ${svc.name} (${svc.id})...`);
      const titles = await getTitlesForSource(svc.id, selection);
      perServiceRaw[svc.name].push(...titles);
    }
  }

  // Step 2. Merge all lightweight results into one set of unique watchmode IDs
  // We dedupe because the same movie might be on Netflix *and* Prime.
  const uniqueById = new Map();
  for (const [svcName, arr] of Object.entries(perServiceRaw)) {
    for (const t of arr) {
      if (!uniqueById.has(t.id)) {
        uniqueById.set(t.id, {
          id: t.id,
          // store which service(s) we saw it under at discovery time;
          // we'll append to this if we see it again.
          discoveredOn: new Set([svcName]),
        });
      } else {
        uniqueById.get(t.id).discoveredOn.add(svcName);
      }
    }
  }

  const allWatchmodeIds = Array.from(uniqueById.keys());
  console.log(`Total unique titles across all services: ${allWatchmodeIds.length}`);

  // Step 3. For each unique ID, fetch full details
  const enriched = [];
  for (const wmId of allWatchmodeIds) {
    console.log(`  Enriching title ${wmId}...`);
    const d = await getDetailsForTitle(wmId);

    // attach discoveredOn info too, since it's nice to show badges in the UI
    const discoveredEntry = uniqueById.get(wmId);
    d.discoveredOn = Array.from(discoveredEntry.discoveredOn);

    enriched.push(d);
  }

  // Step 4. Validate and order by a stable hash so unchanged inputs do not
  // generate noisy whole-file diffs while the deck still feels shuffled.
  validateCatalogue(enriched);
  const ordered = orderDeterministically(enriched);

  // Step 5. Write output catalogue.json
  // This is what you'll import in the frontend.
  await writeJsonAtomically(OUTPUT_FILE, ordered);

  console.log(`\nDone. Wrote ${OUTPUT_FILE} with ${ordered.length} titles.\n`);
}

main().catch(err => {
  console.error(err);
  process.exit(1);
});
