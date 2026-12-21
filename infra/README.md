# Hosting and operations

Movie Vote is a static S3 website behind CloudFront. PeerJS provides signaling; WebRTC carries room messages. There is no application server or room database.

Publishing uses the AWS credentials already on the maintainer's machine. No GitHub publishing role or API-key secret is required. GitHub Actions only runs source checks and tests. A local weekly task runs `scripts/refresh-local.sh` (normally refreshing the catalog every second week) using Node 22 and the ignored `catalogue-builder/.env`; the Mac and scheduler must be available. Failed refreshes leave the published catalog intact. A scheduled Lambda remains an option if unattended reliability becomes necessary.

## Private activity reporting

CloudFront standard logging v2 delivers selected fields to a private S3 bucket in London. This collector was configured on 20 December 2026, separately from the abandoned GitHub publishing-role proposal. No IAM role was created. S3 blocks public access, encrypts objects and expires them after 14 days. Logging/storage use existing usage-billed AWS services; they are not covered by the movie API's free allowance.

Selected fields: date, time, HTTP method, URL path, status, user-agent and edge result. IP addresses, queries, referrers and cookies are excluded. Browser strings and arbitrary request paths can nevertheless contain personal information. Do not make raw logs public.

Production app events are enabled with the local build flag `VITE_USAGE_COUNTS=true`. Fixed paths such as `/_events/room-created` contain no names, room codes, votes or visitor identifiers. Browser Do Not Track and the usage-count opt-out disable app events; ordinary access logging remains independent. The app discloses both. Default/fork builds have events disabled.

The weekly local task generates aggregate JSON and Markdown reports in ignored `.private/`, then gives the owner a short usage summary. The report shows visits, created/joined rooms, started/completed rounds and rounds finding a unanimous match. It excludes recognizable bot user-agents, failed requests and requests outside the reporting window. These are events, not unique humans; JavaScript bots and self-tests can count, and opt-outs/blockers undercount. Logs are delayed and best effort. No historical human-use estimate is possible before collection began.

```sh
python3 -m venv .private/ops-venv
.private/ops-venv/bin/pip install -r infra/requirements.txt
.private/ops-venv/bin/python scripts/traffic-report.py \
  --bucket YOUR_PRIVATE_LOG_BUCKET --days 7 --output .private/usage-report.json
```

Use `--since ISO_TIMESTAMP` to exclude the release smoke-test period. A zero-byte AWS delivery-check marker is not counted as a delivered log. Missing logs are reported as missing evidence, not zero visitors. Raw logs are streamed without local copies; reports contain only fixed-route and event aggregates. A 100 MB compressed-data limit and 5,000-file limit prevent unexpectedly large reports.

`infra/configure-telemetry.py --account ACCOUNT --distribution DISTRIBUTION` prints a plan. Adding `--apply` creates/updates the private bucket and delivery configuration using existing credentials. It deliberately requires a recent SDK for selective log fields. Do not run it from recurring refreshes. To stop collection, remove the CloudWatch Logs delivery in us-east-1 and deploy with the event flag disabled; retained logs expire automatically.
