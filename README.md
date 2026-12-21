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

To fetch real metadata, copy `catalogue-builder/.env.example` to `catalogue-builder/.env` and add your chosen provider key locally. Keep API keys out of frontend environment variables. Then:

```sh
cd catalogue-builder
node buildCatalogue.js --output ../multiplayer-session-app/public/catalogue.json
```

The maintained site uses Movie of the Night. Set `CATALOGUE_PROVIDER=movieofthenight` and `STREAMING_AVAILABILITY_API_KEY` in the builder's local configuration. The builder discovers countries with at least one supported base subscription (Netflix, Prime Video, Disney+ or Apple TV). It excludes rentals, purchases and add-ons. UK, Argentina and US each get two pages per service for both popular and recent selections. Elsewhere, the builder gets one popular page per service and marks films from the current and previous calendar year as recent. All regions refresh together.

Rooms share at most 50 films. The winning film links to the title pages of selected services where the provider supplied a recognized URL. Each browser resolves links from its own catalog. A missing link leaves the service name visible. Availability can change between updates, and streaming platforms may require sign-in.

The older Watchmode adapter remains available for existing keys. It checks plan coverage and remaining quota and considers up to 160 films. Both builders validate the full catalog before replacing the output.

## Check and publish

```sh
npm test --prefix multiplayer-session-app
node --test catalogue-builder/*.test.js
python3 -m unittest discover -s scripts -p 'test_*.py'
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

The Monday task produces a usage report each week. The catalog script skips refreshes within 13 days of success, so it normally publishes every other Monday. The one-day margin allows for run time and clock changes. It requires this computer and its scheduler to be available. Failed validation leaves the live catalog unchanged. Catalogs older than 30 days are rejected by the app; failed scheduled runs therefore need attention.

## Privacy and usage

Room state lives in browser memory. The host receives votes and shares results with participants. Invitation codes use URL fragments, which are not sent in ordinary HTTP requests. Codes are invitations, not authenticated access control; share them with your intended group.

Hosting, PeerJS services and poster hosts receive network traffic. App usage events are implemented but **disabled by default**. They contain fixed event names, with no names, codes, film choices or visitor IDs, honor Do Not Track and support opting out. The maintained deployment enables them with a private, 14-day CloudFront log collector and a weekly aggregate usage report. IPs, queries, referrers and cookies are excluded from that collector; ordinary request logging remains independent of the event opt-out. Fork/local builds require their own collector and matching disclosure before enabling events. See [hosting and telemetry](infra/README.md).

To try the app without adding activity events, open `/#test=1` before creating a room. Use its invitation link or QR code on every device. Manual code entry can count a visit and join attempt before the guest learns it is a test room. A browser’s ordinary page requests still reach the host.

The local dashboard groups selected countries and services, time bands, group sizes, entry sources, devices and faults. After a unanimous result, browsers can keep the peer connection open for up to two minutes. A guest who allows counts can signal a watch click to the host without sending the target URL or service. The host counts at most one successful night. The weekly report distinguishes this from all watch clicks, including repeated and later clicks. It cannot measure actual playback.

## Data and project direction

- [Data-source comparison and monetization constraints](docs/data-sources.md)
- [Roadmap and usage experiment](docs/roadmap.md)
- [Validation record](docs/validation.md)

The public source repository was created from the existing application's source snapshot. The original local project was preserved separately; its historic commits and generated catalog are not republished here. The initial snapshot is on `main`; subsequent improvements are submitted through pull requests. Movie metadata, artwork and service marks remain subject to their owners' terms. Public source availability does not grant rights to republish their datasets.
