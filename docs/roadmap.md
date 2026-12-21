# Roadmap

The initial target is friends choosing something included in the subscriptions available where they are watching. Keep the setup shorter than the discussion it replaces.

## This improvement

- A clearer create/join flow and responsive visual refresh.
- Country and subscription selection, with popular and recent collections.
- A broader, validated static catalog and a local refresh every other Monday.
- Links to the winning film on the selected subscriptions.
- Invitations by link and QR code; no signup.
- One host-selected shared deck, connection readiness, late-join rejection, connection-bound votes, reliable results delivery and explicit disconnect messages.
- Code checks and multiplayer regression tests in a public GitHub repository.
- Private fixed-event counts, a verified collector and a weekly local usage report.

## Next useful experiments

1. Assess commercial artwork terms before adding ads to the Movie of the Night catalog. Keep the website static and use the same catalog schema.
2. Test with a few real groups on separate phones/networks. Browser-tab tests cannot establish reliability across mobile networks, corporate firewalls, Safari or public TURN capacity.
3. Use the weekly usage report: created rooms, joined guests, started/completed rounds, matches and connection failures. Review weekly for a month. A useful first target is ten independently completed movie nights; it is a product experiment, not evidence of a business.
4. Share the free, no-signup tool with friends and a few relevant communities where self-promotion is allowed. Ask whether they found something they actually watched. No promotional messages have been sent.
5. Prioritize fixes from that feedback. Candidate additions: Spanish copy, choosing a different movie after a match, and a simple way to report stale availability.

## Defer until evidence supports them

Accounts, saved history, an application database, host migration, elaborate genre filters, paid promotion and ad infrastructure. Add a small signaling/TURN deployment only if observed connection failures justify the maintenance. If the local refresh becomes unreliable, a scheduled Lambda can run the existing builder without moving room state to a backend.

## Similar products

[Matinee](https://getmatinee.com/movie-night), [SwipeForMovie](https://swipeformovie.com/) and [PicOne](https://picone.app/) already occupy this general space. The useful positioning is a fast, free group decision with accurate local subscription availability. Exact launch dates have not been established, so no claim is made that these predate or followed the original project. The original local repository contains commits dated October 2025.

## Baseline and interpretation

The earlier production review found 11,430 CloudFront requests across 20 November–19 December 2026. That is requests, not visitors or completed rooms; assets, repeat loads and bots can explain it. No application events or access logs were available to establish whether someone actually played. Logging enabled later cannot reconstruct those past sessions.
