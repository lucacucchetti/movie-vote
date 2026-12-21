# Validation record

20 December 2026, local improvement branch:

- 13 frontend tests passed, including catalog validation/filtering and eight multiplayer scenarios: shared deck/results, start/vote phase guards, connection-bound vote identity, disconnect/unanimity, complete-deck completion, timed end/late join, unavailable room and host departure.
- Three catalog-builder tests passed: subscription/country normalization, partial-region rejection and duplicate/incomplete metadata rejection.
- TypeScript checking and production build passed.
- Real Watchmode refresh completed with 159 films for UK/US, estimated 338 credits. Argentina correctly remains disabled. Data is ignored by Git.
- Two real browser tabs connected through PeerJS, both received the same shuffled deck, cast matching votes and received the same unanimous result. No application server was used.
- Desktop screens and a real 390-pixel iframe layout inspected. The narrow layout completed a second multiplayer round and had no horizontal overflow (client width and scroll width both 390). This is responsive-layout coverage, not a mobile-device/network test.
- Fixed and browser-verified invitation hash changes when opening a new room link in an existing tab.
- Source credential checks passed. The known existing Watchmode key is separately checked for exact matches before publishing source. This does not claim a comprehensive security audit.

PR #1 passed GitHub CI, merged and deployed. Live two-tab create/join/vote/result checks passed. Cross-device/mobile-network testing remains a follow-up even if local responsive rendering succeeds.


Usage reporting and alternative-provider follow-up:

- 13 frontend tests, seven builder tests and three reporting tests passed. New coverage includes UK/Argentina/US normalization, subscription-only/expiry rules, regional merges, budget enforcement, preservation of published data on failure, event status/bot/date filtering and missing-log disclosure.
- Movie of the Night real-key validation passed on the free plan: 317 films (UK 220, Argentina 205, US 219) using 49 requests. All 24 country/service/collection combinations passed the frontend parser and filter checks. No ads were enabled.
- The private CloudFront v2 collector was configured with seven selected fields and 14-day retention. No publishing role was created. Delivered records contained exactly the seven selected fields. The live two-tab smoke test produced two visit events, one created room, one guest join, one started/completed round and one match, with no connection failure. This establishes the collection/reporting path, not public usage. Self-test times are excluded from subsequent reports.

21 December 2026, expanded country coverage and watch links

- The provider directory listed 70 countries and 244 supported country/service pairs. The expanded builder plans 281 requests before retries. All regions use the same fortnightly schedule.
- The 14 frontend and nine builder tests cover filtering by service, local link resolution, expired offers, room payloads, reduced service availability, retries and external quota consumption.
- A two-tab local preview with real Brazil Netflix data completed a round. Both participants saw Brazil, the same winning film and the same Netflix title link. This verifies the displayed destination, not playback, subscription validity or availability for a particular viewer.
