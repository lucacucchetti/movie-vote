# Hosting and operations

Movie Vote remains a static S3 website behind CloudFront. There is no application backend or database. PeerJS provides signaling; WebRTC carries room messages directly or through a relay when required.

The catalog builder and `scripts/deploy.sh` use the AWS credentials already available on the machine. No GitHub publishing role, GitHub API-key secret, Lambda or new AWS grants are required. GitHub Actions only runs source checks and tests.

A local weekly task can run `scripts/refresh-local.sh`. It requires Node 22, the AWS CLI, existing publishing credentials and an ignored `catalogue-builder/.env`. The script validates the complete catalog before updating S3; failed refreshes leave the published file intact. The Mac and scheduler must be available. A scheduled Lambda can run the same builder later if unattended reliability becomes important.

## Telemetry decision

Event instrumentation exists but is disabled unless the app is built with `VITE_USAGE_COUNTS=true`. No new logging infrastructure has been enabled. Do not enable the flag until a collection destination and accurate privacy disclosure are in place.

A possible minimal collector is CloudFront standard logging v2 to a private S3 bucket. App events use fixed paths such as `/_events/room-created`, without room codes, names or movie choices. A useful weekly report would show page requests, created/joined rooms, started/completed rounds and rooms finding at least one unanimous film. Counts are events, not unique people. Bots may execute JavaScript, and opt-outs/blockers reduce counts.

`scripts/traffic-report.py` summarizes downloaded JSON logs with those fields. It is prepared code, not an active analytics service. To avoid an unused log archive, enable collection only together with a recurring report. Proposed fields: date, time, HTTP method, URL path, status, user-agent and edge result. Exclude IP, query, referrer and cookie fields; expire private logs after 14 days. Browser strings and arbitrary request paths can still contain personal data. AWS storage/delivery is usage-billed.

The initial combined logging/OIDC request was rejected by automatic approval review. Following the owner's preference, the publishing-role proposal was removed and logging remains unconfigured. No access grants were applied.
