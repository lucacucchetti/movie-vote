# Catalog options

Reviewed 20 December 2026. Provider pricing, coverage and terms can change. This is an implementation decision record, not a grant of rights over film artwork.

| Source                                           | UK + Argentina                                                       | Free commercial use                                                              | Fit                                                                    |
| ------------------------------------------------ | -------------------------------------------------------------------- | -------------------------------------------------------------------------------- | ---------------------------------------------------------------------- |
| Watchmode, existing legacy key                   | UK yes; Argentina excluded                                           | Free plan is noncommercial                                                       | Keep the existing no-ad MVP running while choosing a replacement       |
| Streaming Availability API by Movie of the Night | Both covered, with Netflix, Prime Video, Disney+ and Apple TV        | Official pricing FAQ explicitly permits commercial use on the free tier          | Adapter implemented; real-key validation pending                            |
| TMDB                                             | Metadata and regional watch-provider data                            | Free API is for noncommercial use; commercial licensing requires contacting TMDB | Good metadata source, does not solve the ad-license question by itself |
| Wikidata                                         | Film metadata; not a reliable current subscription-availability feed | Structured data is CC0                                                           | Useful supplemental identifiers, not the primary catalog               |
| TVmaze                                           | Television-focused                                                   | API uses CC BY-SA with attribution/share-alike obligations                       | Poor fit for this film-focused MVP                                     |

## Preferred next step

Movie of the Night's current free plan offers 1,000 API requests per month, all endpoints/catalogs, no payment details required and no request overage fees. Its pricing FAQ permits commercial use and local caching. Coverage currently lists 18 services in Argentina and 30 in the UK. A small weekly selection should be a reasonable fit, but actual request consumption and response quality must be measured with a real key before switching.

Sources: [pricing and FAQ](https://www.movieofthenight.com/about/api/pricing), [country/service coverage](https://www.movieofthenight.com/about/api/services), [terms](https://developers.movieofthenight.com/terms-and-conditions), [API documentation](https://docs.movieofthenight.com/).

The terms reviewed were updated 7 December 2026. They permit end-user recommendation apps and storage needed for those apps, require attribution, and prohibit reselling the provider's database as a standalone data product. The free image CDN allowance is 1 GB/month with suspension rather than overage billing. Rights to third-party artwork, logos and descriptions are excluded from the provider's license: commercial API permission is not a blanket poster license.

Migration needs a new free account/API key. No account has been created, agreement accepted or paid subscription started. The implemented adapter keeps the key local, fetches during the weekly build, normalizes to v2 and enables Argentina only after real listings pass validation. It normally needs 25–49 requests per refresh, has a 60-attempt hard cap including retries and a 600-request local rolling 32-day budget. Requests made elsewhere with the same key still count against the provider allowance. Replace Watchmode attribution when the data changes. Do not combine a commercial feed with retained noncommercial metadata and assume the entire catalog becomes commercially licensed.

## Other sources

[TMDB's FAQ](https://developer.themoviedb.org/docs/faq) distinguishes free noncommercial usage from commercial licensing and explains attribution requirements. [Wikidata licensing](https://www.wikidata.org/wiki/Wikidata:Licensing) covers CC0 structured data. [TVmaze API documentation](https://www.tvmaze.com/api) describes its licensing and scope. [Watchmode](https://api.watchmode.com/) publishes plan and usage terms; this account's dashboard and regions endpoint confirmed Argentina is unavailable on its legacy free plan.

## Advertising decision

Do not install ads on the current Watchmode free catalog. The next practical step is to validate the alternative provider and resolve artwork usage before applying to an ad network. Then review that network's approval, privacy and consent requirements for the actual deployment.

Revenue is uncertain until there is recurring human use. An illustrative calculation, not a forecast: at £1–£5 earned per 1,000 eligible pageviews, £1/month needs roughly 200–1,000 monetized views; £10/month needs 2,000–10,000. Actual rates, fill and blockers can change this substantially. Measure completed movie nights first. A small sponsorship or donation link may eventually fit better than ads interrupting a voting round, but neither bypasses data-license restrictions.
