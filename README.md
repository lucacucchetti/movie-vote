# Movie Vote

Pick a film together in a short browser room. Choose the country and subscriptions available where you will watch, share an invitation link or QR code, vote, and see the group's shortlist. No account or installation is required.

The website is a static React/Vite app. A host browser owns the room; PeerJS signaling helps browsers establish WebRTC connections. Some networks require a relay. There is no Movie Vote login service, application server or database. The host must keep the tab open; refreshing it loses the room. Rooms accept 2–12 people and lock once voting begins.

## Run locally

Use Node 22 or later:

```sh
npm ci --prefix multiplayer-session-app
npm ci --prefix catalogue-builder
node scripts/demo-catalogue.mjs
npm run dev --prefix multiplayer-session-app
```

The demo catalog contains fictional films and does not require an API key. It is intentionally rejected by the deployment script. Generated catalogs and credentials are ignored by Git.

To fetch real metadata, copy `catalogue-builder/.env.example` to `catalogue-builder/.env` and add your Watchmode key locally. Then:

```sh
cd catalogue-builder
node buildCatalogue.js --output ../multiplayer-session-app/public/catalogue.json
```

The builder checks plan coverage and remaining quota, combines popular/recent picks across services, and validates availability before replacing the output. It considers up to 160 films; each room has at most 50. Only supported base subscriptions are included, not rentals, purchases or extra channel subscriptions. The current key enables UK/US data but not Argentina. The UI represents unavailable countries explicitly instead of substituting another country's catalog.

## Check and publish

```sh
npm test --prefix multiplayer-session-app
node --test catalogue-builder/*.test.js
python3 scripts/check-public-source.py
npm run build --prefix multiplayer-session-app
```

GitHub Actions runs these checks using fictional data, without credentials. Publishing is a local operation using existing AWS credentials:

```sh
SITE_BUCKET=your-site-bucket DISTRIBUTION_ID=your-distribution bash scripts/deploy.sh
```

This uploads hashed assets first, then the entry point, and invalidates the mutable paths. It keeps old assets for open tabs and rollback. Enable bucket versioning before deploying; recovery requires restoring matching previous index and catalog objects. Protocol v2 uses separate room identifiers from the old app, so old and new clients cannot accidentally join each other's rooms.

A weekly local task can run:

```sh
SITE_BUCKET=your-site-bucket DISTRIBUTION_ID=your-distribution bash scripts/refresh-local.sh
```

This only publishes the catalog and skips if a successful refresh ran in the previous six days. It requires this computer and its scheduler to be available. Failed validation leaves the live catalog unchanged. Watchmode catalogs older than 30 days are rejected by the app; failed scheduled runs therefore need attention.

## Privacy and usage

Room state lives in browser memory. The host receives votes and shares results with participants. Invitation codes use URL fragments, which are not sent in ordinary HTTP requests. Codes are invitations, not authenticated access control; share them with your intended group.

Hosting, PeerJS services and poster hosts receive network traffic. App usage events are implemented but **disabled by default**. They contain fixed event names, with no names, codes, film choices or visitor IDs, honor Do Not Track and support opting out. Enabling them requires a collector and matching privacy disclosure. See [hosting and telemetry](infra/README.md).

## Data and project direction

- [Data-source comparison and monetization constraints](docs/data-sources.md)
- [Roadmap and usage experiment](docs/roadmap.md)
- [Validation record](docs/validation.md)

The public source repository was created from the existing application's source snapshot. The original local project was preserved separately; its historic commits and generated catalog are not republished here. The initial snapshot is on `main`; subsequent improvements are submitted through pull requests. Movie metadata, artwork and service marks remain subject to their owners' terms. Public source availability does not grant rights to republish their datasets.
