# Hosting and operations

Movie Vote is a static S3 website behind CloudFront. PeerJS provides signaling; WebRTC carries room messages. There is no application server or room database.

Publishing uses the AWS credentials already on the maintainer's machine. No GitHub publishing role or API-key secret is required. GitHub Actions only runs source checks and tests. A local weekly task runs `scripts/refresh-local.sh` (normally refreshing the catalog every second week) using Node 22 and the ignored `catalogue-builder/.env`; the Mac and scheduler must be available. Failed refreshes leave the published catalog intact. A scheduled Lambda remains an option if unattended reliability becomes necessary.

## Private activity reporting

CloudFront standard logging v2 delivers selected fields to a private S3 bucket in London. This collector was configured on 20 December 2026, separately from the abandoned GitHub publishing-role proposal. No IAM role was created. S3 blocks public access, encrypts objects and expires them after 14 days. Logging/storage use existing usage-billed AWS services; they are not covered by the movie API's free allowance.

Selected fields: date, time, HTTP method, URL path, status, user-agent and edge result. IP addresses, queries, referrers and cookies are excluded. Browser strings and arbitrary request paths can nevertheless contain personal information. Do not make raw logs public.

Production app events are enabled with the local build flag `VITE_USAGE_COUNTS=true`. Fixed paths such as `/_events/room-created` contain no names, room codes, votes or visitor identifiers. Browser Do Not Track, Global Privacy Control, test mode and the usage-count opt-out disable app events; ordinary access logging remains independent. The app discloses both. Default/fork builds have events disabled.

The weekly local task generates aggregate JSON, Markdown and offline HTML reports in ignored `.private/`, then gives the owner a short usage summary. The report shows visits, created/joined rooms, started/completed rounds and rounds finding a unanimous match. It excludes recognizable bot user-agents, failed requests and requests outside the reporting window. These are events, not unique humans; JavaScript bots and self-tests can count, and opt-outs/blockers undercount. Logs are delayed and best effort. No historical human-use estimate is possible before collection began.

```sh
python3 -m venv .private/ops-venv
.private/ops-venv/bin/pip install -r infra/requirements.txt
.private/ops-venv/bin/python scripts/traffic-report.py \
  --bucket YOUR_PRIVATE_LOG_BUCKET --days 7 --output .private/usage-report.json
```

The build emits a static marker for each entry in `src/usage-events.json`. No new AWS services or database are needed. Open the HTML file locally. Weekly history is derived from daily event totals in the adjacent `usage-history` directory. The report rereads up to 13 previous UTC days to correct late arrivals by replacing days, keeping the latest 12 observed weeks visible. Only aggregates persist locally. An optional `--baseline PATH` takes local JSON with an ISO `since`, optional `metricsSince` and optional `excludeMinutes` array of confirmed test times in UTC. An exclusion covers that entire minute.

Read joins per attempt as an estimate. The browser may close without sending an exit. Device type comes from the existing user-agent field and referral buckets are classified locally. The winner-link check measures missing recognized URLs only. Cross-origin playback and destination errors are not observable. Errors send a fixed name once per page with no trace or message. Cost estimates use London S3 Standard list rates (USD 0.0053 per 1,000 PUT/LIST, 0.00042 per 1,000 GET, 0.024 per GB-month). They approximate log volume and marker GETs, excluding transfer, credits, and other traffic. See [S3 pricing](https://aws.amazon.com/s3/pricing/) and [CloudFront log delivery](https://docs.aws.amazon.com/AmazonCloudFront/latest/DeveloperGuide/standard-logging.html).

Use `--since ISO_TIMESTAMP` to exclude the release smoke-test period. A zero-byte AWS delivery-check marker is not counted as a delivered log. Missing logs are reported as missing evidence, not zero visitors. Raw logs are streamed without local copies; reports contain only fixed-route and event aggregates. A 100 MB compressed-data limit and 5,000-file limit prevent unexpectedly large reports.

`infra/configure-telemetry.py --account ACCOUNT --distribution DISTRIBUTION` prints a plan. Adding `--apply` creates/updates the private bucket and delivery configuration using existing credentials. It deliberately requires a recent SDK for selective log fields. Do not run it from recurring refreshes. To stop collection, remove the CloudWatch Logs delivery in us-east-1 and deploy with the event flag disabled; retained logs expire automatically.
