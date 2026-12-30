# Customer keyword search trial

Android build 9 and the Open Market 06 iPhone preview use the Supabase `marketplace-search` function by default. Guests, customers and staff can search 1688, Alibaba.com and ChinaGoods. This route uses the shared free Apify allowance and returns up to three keyword matches or five photo matches. A shopper must confirm before sharing a photo. YiwuGo is catalogue only.

The API.SH and DataGuru trial below is separate. It uses the existing guest gateway on a persistent server. To test that gateway, set `EXPO_PUBLIC_MARKETPLACE_ORIGIN` to its HTTPS origin in a separate build. The static website alone cannot run the gateway.

## Trial settings

Run on Node 24 using the existing gateway setup. Start with a private instance and its own persistent `CS_DATA_DIR`. Keep the reverse proxy private until the trial passes. Never expose the operator routes or provider keys in an app bundle. Run `node --test *.test.mjs` for the isolated tests.

- Choose `CS_KEYWORD_PROVIDER=apish` with the protected API.SH key, or `CS_KEYWORD_PROVIDER=dataguru` with the server-only `DATAGURU_API_KEY`. Leave `CS_APIFY_ONLY` unset. With no selection the existing service keeps its previous behavior.
- Set `CS_MARKETS=1688,alibaba` and `CS_MAX_RESULTS=20` for a two-source trial. Use only approved markets. `CS_IMAGE_MARKETS` is a separate list for display rights. Omit photo and link provider credentials on an isolated keyword-only trial when unnecessary.
- `CS_SHARED_KEYWORDS=bags,shoes` allows the two exact normalized catalogue terms to share checked results across sessions for 15 minutes. Leave it empty to keep searches private. Translations run first, so boorsooyin resolves to bags. Other successful terms stay within the same guest session for two minutes. Photos and product links never share this cache.
- All returns available cached pages together. On a cold search it chooses 1688 first, or Alibaba.com when 1688 is disabled. Only a specific selection requests the other source. One new page per action at most, five concurrent keyword calls and no retry or provider fallback. API.SH has a 12-second upstream timeout and DataGuru has an eight-second timeout. The mobile keyword screen gives the gateway 18 seconds including guest session setup. The catalogue and cancel button remain available. Explicit unsupported market selections stay off. The existing photo and link paths have separate controls.
- With the mobile client on this branch, set `CS_KEYWORD_FULL_PAGE=true` to keep a full keyword page. The default remains at most 20 per source for older clients. API.SH can return up to 60 products from 1688 or 48 from Alibaba.com. DataGuru requests up to 20 from 1688 or 40 from Alibaba.com. Supplier availability, ads, invalid links, unsupported currencies and country filters can reduce that number. Prices are indicative and require a quote.

## Search to basket

Customers and staff use the same shopping controls. A card with a valid supplier link, minimum and estimated price can add its first valid quantity to the normal account basket. The details screen allows another quantity or an optional WhatsApp message. A guest selects one product, signs in and confirms the pending add. The app discards that selection on cancellation, account changes or expiry after five minutes.

The adapters read explicit minimums, units, increments and price tiers. A minimum of 10 and a required multiple of 6 starts at 12. The app uses matching tier prices and otherwise estimates from the high end of a supplier range. A missing or conflicting minimum stays unknown. Opening search results and changing quantity require no extra provider requests.

In gateway mode, an explicit detail check on 1688 or Alibaba.com can reserve one additional API.SH credit on a cache miss. Both keyword providers require a configured API.SH key and free allowance for this check. The trial declines the lookup if either is missing. These checks are outside the keyword cost estimate. The legacy staff-only preview continues to use its existing metered link lookup. A failed lookup leaves the cart untouched.

The order remains pending for ChinaSuuq to confirm price, stock and shipping. Local minimum and pack checks apply in the product view, basket store and checkout. The order service checks the merchandise floor and recalculates currency and fees. It has no independent source of live stock or supplier minimums for newly discovered links. Keep supplier review in place before settlement.

Run `npm run verify:states` and `npm run verify:basket-pricing` from `apps/mobile` to exercise real store mutations, account separation, supplier constraints, order thresholds and sharing.

## Live sample and offline checks

On 30 December 2026 a private API.SH test queried `bags` once per market in parallel. Neither response came from the provider cache. The timing covers the upstream request and response parsing inside Supabase. Shopper network time and image downloads are excluded.

| Market | Returned | Ads excluded | Distinct listings with product link, price and image URL | Seconds |
| --- | ---: | ---: | ---: | ---: |
| 1688 | 60 | 0 | 60 | 6.38 |
| Alibaba.com | 48 | 5 | 43 | 8.36 |

Both requests returned HTTP 200 at one free credit each. The test endpoint was disabled and verified to return HTTP 410. Only counts were collected. Product pages, image availability, price accuracy, stock and cross-market duplication were not checked. A single query per market cannot establish typical latency. DataGuru has only been checked against documentation, samples and synthetic responses.

The mobile tests use fixtures. Run `node apps/mobile/scripts/verify-marketplace-search.mjs` from the repository root and `node --test *.test.mjs` here. The gateway tests exercise a 60 + 43 response through the mobile parser, two-market reuse, account isolation, transport errors and allowance exhaustion.

## Controlled check

Use a dedicated free-only account, verify its remaining credits and disable automatic purchases. The ledger starts empty. The operator can grant only a confirmed free allowance. DataGuru uses millionths of a US dollar, up to 1,000,000 for the trial. API.SH uses credits, up to 1,000. Use the existing trusted grant command in `marketplace-config.mjs`. Choose an expiry no later than the free allowance expiry. Never reset or rotate the ledger to replenish the trial.

With a free grant and provider permission, `node check-keywords.mjs --use-free-allowance` requests bags, shoes and wireless headphones once per authorized source. Both sources together reserve at most 3,900 micro-USD from a DataGuru free balance or six API.SH credits. The command reports counts and elapsed time without printing any key or raw listings. Check product relevance and image rights separately. The operator can use `node marketplace-config.mjs stop dataguru` or `node marketplace-config.mjs stop apish` to block further reservations. Previously cached results can still appear until they expire.

## Economics

As of 2026-12-30 the [DataGuru 1688 rate](https://dataguru.cc/apis/1688-product-search/) is $0.0007 per 20 results and the [Alibaba.com rate](https://dataguru.cc/apis/alibaba-product-search/) is $0.0006 per request. [API.SH](https://api.sh/pricing) charges one credit per page for these two keyword routes. The local ledger conservatively keeps a reservation even if a request fails. Confirm rates and actual debits before activation.

At 2,000 searches a day over 30 days and an even split between markets, 60,000 uncached single-page calls cost $39 on DataGuru. At 30% served locally, 42,000 calls cost $27.30. Searching both sites for every request would cost $78 with no reuse. Estimates exclude taxes, hosting, photos, details, translation and additional pages. The trial does not enable paid use.
