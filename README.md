# Local Movie Session Picker

This repository contains two pieces:

- `catalogue-builder/` – a small Node script that fetches data from Watchmode and produces a normalized `catalogue.json`.
- `multiplayer-session-app/` – a Vite + React front-end that lets people join a PeerJS session, swipe through the shared catalogue, vote, and review the final tally.

Use Node 20 or newer for frontend builds. The machine's legacy Node 16 installation cannot run the installed Vite version.

The workflow is:

1. Build or refresh the catalogue.
2. Drop the generated `catalogue.json` into the front-end’s `public/` directory.
3. Develop locally with Vite or produce a static build.
4. Upload the contents of `dist/` to S3 (or any static host) together with the catalogue file.

---

## 1. Building the catalogue

1. `cd catalogue-builder`
2. `npm install` *(first run only)*
3. Create a `.env` file with your Watchmode API key:
   ```
   WATCHMODE_API_KEY=your-key-here
   REGION=GB   # optional, defaults to GB
   ```
4. Generate a review candidate without replacing the current catalogue:
   ```
   npm run build:review
   ```
   This writes the ignored `catalogue.candidate.json` in the same directory. Review its title mix, streaming availability, posters, and descriptions before publishing it.
5. Once approved, copy that file into the Vite app so it is served as a static asset:
   ```
   cp catalogue-builder/catalogue.candidate.json multiplayer-session-app/public/catalogue.json
   ```

The front-end loads `./catalogue.json` at runtime, so make sure it is deployed beside the compiled app.

---

## 2. Developing the multiplayer app

1. `cd multiplayer-session-app`
2. `npm install`
3. Start the dev server:
   ```
   npm run dev
   ```
   Vite proxies static files from `public/`, so the freshly copied `catalogue.json` is available.

Open the printed localhost URL (the CLI may remap ports; look for the exposed port in the console). Hosts can open a lobby, share the code, and begin a timed session. Guests vote locally and their choices travel through PeerJS back to the host.

---

## 3. Building & deploying

```
cd multiplayer-session-app
npm run build
```

The static bundle lands in `multiplayer-session-app/dist/`. Upload the entire folder to S3 (or your host of choice) **including** `catalogue.json`. Because the app uses PeerJS’s default broker, it must be served over HTTPS for peers to connect.

---

For an application release, upload hashed assets with a long immutable lifetime, then upload the two changeable entry files with revalidation and invalidate only those paths:

```
aws s3 cp dist/assets/ s3://movie-vote.cucchetti.link/assets/ \
  --recursive \
  --cache-control 'public, max-age=31536000, immutable'
aws s3 cp dist/index.html s3://movie-vote.cucchetti.link/index.html \
  --content-type text/html \
  --cache-control 'max-age=0, must-revalidate'
aws s3 cp dist/catalogue.json s3://movie-vote.cucchetti.link/catalogue.json \
  --content-type application/json \
  --cache-control 'max-age=0, must-revalidate'
aws cloudfront create-invalidation \
  --distribution-id E38U03KQG69GM8 \
  --paths / /index.html /catalogue.json
```

Content-hashed assets do not need invalidation because every changed build gets a new URL. A catalogue-only release should upload only `catalogue.json`, preserving any frontend changes that have not been deliberately released:

```
aws s3 cp public/catalogue.json s3://movie-vote.cucchetti.link/catalogue.json \
  --content-type application/json \
  --cache-control 'max-age=0, must-revalidate'
aws cloudfront create-invalidation \
  --distribution-id E38U03KQG69GM8 \
  --paths /catalogue.json
```

The S3 bucket should have versioning enabled before a catalogue overwrite so the previous object can be recovered.

## Data attribution

The catalogue builder pulls title data and availability information from the [Watchmode](https://www.watchmode.com/) API. Please review and comply with Watchmode’s usage guidelines when publishing or redistributing the generated catalogue.
