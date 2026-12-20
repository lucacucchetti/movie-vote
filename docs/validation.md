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

Remaining release checks: GitHub CI and live deployment smoke check. Cross-device/mobile-network testing remains a follow-up even if local responsive rendering succeeds.
