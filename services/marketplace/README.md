# ChinaSuuq · private commerce adapters

For customer marketplace search, follow [SETUP.md](SETUP.md). The customer server is marketplace-server.mjs. It serves a separate quote-only /api/marketplace/search route. The following notes concern staff search in routes.mjs, pricing and payment simulations. No live payment host is enabled.

Run `npm install --no-audit --no-fund` in this folder for the Sharp photo tests, followed by `node --test *.test.mjs`. Tests use local fixtures. No credentials are required.

## Legacy checkout rehearsal pricing (not the current commercial policy)

**This is an inactive simulation.** The owner-approved whole-cart rate tiers now live in [the current revenue policy](../../docs/REVENUE_AND_COMMISSION.md). The negotiated bulk branch below is a historical test fixture, not the approved 5% tier and not production charging. Do not activate it without the coordinated versioned checkout update.

Use `priceBasket` with integer USD cents, server-confirmed unit prices, quantities and SKU minimums. Staff-approved freight, duty, inspection, consolidation and repacking charges are separate. The minimum and service fee apply to merchandise only. Round the fee once to the nearest cent, with a half cent rounded up.

| Merchandise | Outcome |
| --- | --- |
| $149.99 | Blocked, $0.01 short even when freight exceeds $150 |
| $150.00 | $12 fee, $162 before additional charges |
| $500.00 | $40 fee, $540 before additional charges |
| $500.01 | $30 fee, $530.01 before additional charges |
| $1,999.99 | $120 fee, $2,119.99 before additional charges |
| $2,000 and above | Require a staff-approved negotiated quote of 400–500 basis points |

The full-cart change from 8% to 6% makes a basket one cent over the threshold cost $9.99 less. The preview preserves that policy. A future marginal-rate alternative would require a separate business decision. The negotiated quote must be a new authorized server record accepted by the customer.

## Server contracts

Bind `createHandler` in `routes.mjs` to a private Node runtime with Web Request and Response support. This code has no network listener. The following table describes the provided handler.

| Method and path | Inputs | Behavior |
| --- | --- | --- |
| POST /api/catalog/search | Exactly one of text, link or imageRef, with an optional market | Local first. A pasted product URL in text also takes the single-market link path. |
| POST /api/catalog/compare | Exactly one of text or imageRef, plus markets | Returns one result per requested source in the given order. Explicit market list required. Links cannot fan out. |
| GET /api/admin/usage | Admin session | Reserved and remaining provider allowances, expiration and lifetime request counts |
| POST /api/checkout | orderId only | Validates ownership and starts a single sandbox hosted session for an approved quote |
| POST /api/checkout/wallet | orderId, method, account | Starts one mobile wallet payment for an approved order using a documented sandbox account |
| POST /api/checkout/status | orderId only | Checks the authenticated buyer's existing wallet payment without initiating another debit |
| GET /pay/return | order_id, sid | Looks up the buyer's order, then checks the transaction with authenticated Sifalo Verify v2 |
| POST /api/payments/sifalo/webhook | Unmodified JSON bytes and Sifalo headers | Validates signature and age, verifies the debit, queues refund review through the trusted application hook |

Supply these functions using the existing application backend. Keep these decisions off the device.

- `readContext(request)` checks rate limits, session validity, origin and CSRF protection. Return a server-derived object with `allowed`, `scope`, `role` and `userId` when authenticated. Assign an opaque guest scope for local browsing. Only the staff roles `buyer` and `admin` receive private leads. No browser-provided role is trusted.
- `lockedOrder(orderId, ctx)` returns an immutable confirmed quote with `owner`, `orderId`, `revision`, `confirmed` and `lockedBasket` as used in the tests. Verify outstanding balance, latest SKU, stock, minimums, FX, correctly allocated extras, quote expiry, city coverage, fulfillment terms and the customer's consent. Reject unpaid differences, partial payments, stale quotes and unapproved negotiations. For a payment return, resolve ownership against the original frozen revision even if it has just expired. Never reuse an order ID for changed terms.
- `queueRefund(event)` durably records a refund review, deduplicated by `eventId`. Resolve the original debit and refunded amount using the merchant account before changing the order. No automatic refund, inventory release, notification or fulfillment occurs in this package.

## Existing ChinaSuuq implementation

The companion mobile basket patch proposes `submit_mobile_order_v2`. Treat its pending order as the beginning of quote review. Keep the existing authenticated `apps/web/supabase/functions/cart-validate` checks. Require an authorized review for uncatalogued supplier links and discount or FX changes. The preview's HTML catalog has illustrative values and is ineligible for settlement.

For production, port the local ledger's unique order, transaction, delivery and event constraints plus atomic reservation operations to the private application database. A temporary filesystem or multiple disconnected SQLite files would reset allowances and duplicate settlement. The Node modules are separate from the Deno Edge Functions. An authenticated service may call them from a private Node backend, or the same contracts can be implemented in Deno with transactional database functions.

Review the existing `apps/web/supabase/functions/payment-reconcile` staff flow and `202610310001_payment_sync_trigger_fix.sql` before integration. Store settlement once with a unique provider and SID. Use decimal USD in the existing payment amount column, converted from exact cents, and preserve the trigger's balance calculation. Only one authorized workflow may advance an order. Reconcile full payment and any refunds before purchase. Keep all sandbox events separate from production orders.

## Free-first search

1. Construct `createSearch(db, options)` with a trusted `local` callback that returns only approved matches for the requested market. Include Somali aliases, translation mappings and existing offer IDs. Resolve repeat image references locally where authorized. Local matches make zero external calls.
2. External lookup stays off by default. A private test requires `enabled: true`, an explicit server fetcher, confirmed source rights in `approvedMarkets`, the relevant server token and a trusted `authorize(query, ctx)` callback. The callback must check allowed content, sharing consent, privacy, user role, throttling and remaining free-only account status on every request. Use a staff sourcing queue for expensive or uncertain lookups. Refuse paid balances, billable fallback and unknown plan status.
3. For image search, resolve the opaque reference against the current user and a unique immutable asset revision. Only HTTPS JPEG/PNG URLs at the exact configured `photoOrigin` with paths like `/approved/product-001.jpg` are accepted. The trusted service controls that host and must prevent open redirects. Remove metadata and personal content, use short-lived links, handle deletion requests, review provider retention, and never send cookies. Do not use arbitrary customer-supplied external URLs.
4. An authorized operator calls `grantFreeAllowance` with a separately verified remaining balance, billing expiry in epoch milliseconds, and `freeOnlyConfirmed: true`. Keep an additional buffer for concurrent account usage or platform costs. All workers must share one ledger. No grant is automatic. The current period cannot be reset from the UI. `stopProvider` reduces the remaining allowance to zero. The preview's budget simulation does not change these records.
5. A single search can send at most one external request. For a text or photo search, `auto` checks the full local catalog before trying only 1688. A product link selects its own source. The server sets `limit` from 1 through 20, default 10. Coalescing and bounded caching are scoped to one process, scope, user and role. A successful private lookup is cached for 15 minutes. Provider failures and misses have a one-minute cooldown. Use a shared cache with access control, expiration and single-flight locks before scaling out.
6. Additional server flags default to false. Set `allowCompare` only after authorizing multiple requests for one staff action. Set `allowLinkLookup` for direct IDs and `allowYiwugoText` for Yiwugo keywords. Each operation still requires all checks above. The authorization hook sees the normalized query, market, kind, provider, actor if applicable, ceiling, limit and comparing flag. Check all of them against an approved task. No request body accepts these flags or a provider token.

| Market | Requested method | Reserved allowance per request |
| --- | --- | --- |
| 1688 photo | TopAPI with details off | 200 micro-USD × result cap |
| Yiwugo photo | TubeText, Yiwugo only | 10,050 micro-USD |
| Chinagoods photo | FalconScrape | 20,050 micro-USD |
| Alibaba.com photo or text | API.SH first page | 1 credit |
| 1688 text | API.SH exact query | 1 credit |
| 1688 or Alibaba.com product link | API.SH product detail by ID | 1 credit |
| Yiwugo text | Rel8ble, no details or ads | 800 micro-USD × result cap |
| Yiwugo product link | Rel8ble, one canonical ID | 800 micro-USD |
| ChinaGoods text or product link | Approved local listing or quote review | None |
| Other sources and unsupported modes | Local catalog or quote review | None |

One million micro-USD equals $1. Apify receives a maximum run charge, a result cap, limited permissions and no automatic restart. An unrecognized charge from API.SH triggers a stop. Reservations stay spent even for ambiguous responses. This is a conservative internal limit. Neither the ledger nor the analytics screen reads live billing balances. Confirm actual provider controls, plan limits, precision of fractional run caps, permitted actor builds and account-wide usage before a pilot. If the provider cannot enforce a free-only account ceiling, keep it offline. Never increase a cap automatically after a rejection. API.SH and Apify access do not grant resale or media rights. Obtain written Yiwugo authorization before commercial use. Recheck exact variant, quantity tier, fulfillment and supplier permission before turning any lead into a catalog item.

### Connecting an approved catalog

For a local-only installation, supply `createSearch(db, { local })` to `createHandler`. The `local(query, ctx)` hook must check catalog visibility, stock, destination, source rights and current approval for every record and return customer-safe fields only. The destination comes from trusted application context. A market identifies the source of the listing, independent of the shopper's city. Implement the following query types in the catalog.

| Query kind | Additional fields | Lookup |
| --- | --- | --- |
| text | text | Normalized keyword or local alias. Restrict results to the specified market unless it is auto. |
| photo | imageRef | Match a private, owned image reference against approved listing imagery. This package does not host photos or compute embeddings. |
| link | productId, key | Exact match by upstream market and decimal string ID. Keep long ChinaGoods IDs as text. |

Use the dependency-free `parseProductLink(raw)` from `product-link.mjs` on staff catalog edits and store the result's `url` as `marketLink`. Index the returned `key` where available. It combines market and ID and survives supported mobile/desktop URL variations. The adapter rechecks the key of each returned offer using its `marketLink`, or the explicit fields `market` and `productId` if no link is present. A local SKU alone cannot establish an upstream match. The parser strips query strings and fragments and never opens the URL. A recognized site without a stable ID can only produce a quote request. Host spoofing, credentials, conflicting market or ID, and unrecognized external URLs are rejected. Authorized providers receive a decimal string ID or a fixed Yiwugo URL assembled from the ID.

For example, the same storefront can send any of the following JSON bodies to the indicated routes.

| Route suffix | Request body |
| --- | --- |
| /search | `{"text":"sameecado","market":"auto"}` |
| /search | `{"link":"https://detail.1688.com/offer/123.html"}` |
| /compare | `{"imageRef":"approved-photo","markets":["1688","yiwugo","alibaba","chinagoods"]}` |

Shoppers receive only `{state, offers}` with state `local` or `request-quote`. Comparisons return `{kind, results}` with a market on each result. The quote state prompts an explicit sourcing request. It does not create an order or transmit customer information. Guest and customer requests cannot spend an allowance.

Staff may also receive `review`, `no-match`, `source-off`, `local-only`, `restricted`, `allowance-stop`, `busy` or `unavailable`. External responses identify the source market and provider, the server check time, a local cache flag and an optional provider cache flag. A check time does not establish listing freshness. Private `leads` are unverified and cannot go into checkout. Raw images and supplier contacts are excluded. Indicative prices, units, minimums and tier breaks require manual confirmation. Compare validates 1–4 distinct market IDs before work starts and checks each source separately. Run authorized multi-source requests in a private queue since provider timeouts can accumulate. A failed source does not erase other results or trigger paid fallback.

## Sifalo Pay staging

The default `createSifalo(db)` refuses checkout. A separately authorized staging integration supplies `staging: true`, server-side `user`, `key`, `webhookSecret`, `fetcher` and a trusted HTTPS `siteOrigin` with no trailing slash. Use only the test credentials from the .net merchant portal. Do not embed secrets in this package, Expo, browser storage, analytics or logs. The hosted page handles wallet and card data. The preview uses USD only. Confirm merchant eligibility and local wallet availability independently for each destination.

Configure the webhook separately in the merchant portal. Preserve raw request bytes. The code checks HMAC-SHA256, a five-minute signature window, matching delivery IDs, authenticated Verify v2, matching order and SID, debit type, currency and amount. Only success with code 601 settles. The sandbox ledger emits one recorded payment event per order. The browser return has no authority to mark it paid. A checkout timeout, restarted server or expired internal session prompts manual reconciliation. Do not create duplicate orders to retry payment. Sessions cache their sensitive URLs only in memory for up to five minutes.

For a hosted server, use a durable webhook inbox with quick acknowledgement and a worker for the potentially long verification call, plus scheduled reconciliation of unconfirmed events. Require a separate approval and deployment review for live payment endpoints. No real payment, merchant enrollment or remote provider test was made.

### Mobile money

The wallet routes also require `walletStaging: true` and an independent random `walletBindingSecret` of at least 32 characters. Keep the same secret across workers and restarts. Use a shared persistent ledger. Leave both staging switches disabled for public builds. The disconnected preview does not request customer account numbers.

| Buyer label | Method | Staging gateway | Published success example |
| --- | --- | --- | --- |
| EVC Plus, ZAAD, SAHAL or Waafi | `evc`, `zaad`, `sahal`, `waafi` | `waafi` | `252611111111` or `252631111111` |
| eDahab | `edahab` | `edahab` | `252621111111` |
| Premier Wallet | `premier` | `pbwallet` | `00252621111111` |

These examples are test IDs. The sandbox shares a gateway and a pool of test IDs across the first four labels. It cannot confirm which carrier actually serves a buyer. Send account IDs as strings to preserve leading zeros. Never collect a PIN, one-time code or card details. Keep request bodies out of logs. The ledger stores a keyed fingerprint of the chosen wallet, order and account. Use the hosted flow for cards. That page is managed and branded by the provider.

On `pending`, ask the buyer to approve on their phone. Use the status endpoint with backoff and stop polling on a final status. On `failed`, `insufficient` or `review`, keep the order unpaid and reconcile before offering another attempt. Hosted and native channels share a single order reservation. A timeout blocks another debit even after restarting the server. Verification uses the SID when known or the order reference otherwise. The verified account and gateway must match the original intent. Only the authenticated settlement record can lead to fulfillment.

## Documentation checked

- [Wallet gateways](https://developer.sifalopay.com/docs/e-wallet-api), [declines and timeouts](https://developer.sifalopay.com/docs/decline-and-timeout)
- [Sifalo hosted checkout](https://developer.sifalopay.com/docs/hosted-checkout), [sandbox](https://developer.sifalopay.com/docs/sandbox), [merchant verification](https://developer.sifalopay.com/docs/verify-v2), [signed webhooks](https://developer.sifalopay.com/docs/webhooks)
- [Apify run controls](https://docs.apify.com/api/v2/actor-run-sync-get-dataset-items-post), [TopAPI](https://apify.com/topapi/1688-image-search-scraper), [TubeText](https://apify.com/tubetext/alibaba-yiwu-image-search), [FalconScrape](https://apify.com/piotrv1001/chinagoods-image-search-scraper)
- [API.SH 1688 text](https://api.sh/docs/1688-search), [Alibaba.com text](https://api.sh/docs/alibaba-search), [Alibaba.com photo](https://api.sh/docs/alibaba-image-search), [usage terms](https://api.sh/legal/terms)
- [1688 ID lookup](https://api.sh/docs/1688-product), [Alibaba.com ID lookup](https://api.sh/docs/alibaba-product), [Rel8ble Yiwugo text and ID](https://apify.com/rel8ble/yiwugo-scraper)
- [Yiwugo declaration](https://en.yiwugo.com/web/declaration.html), [partner options](https://en.yiwugo.com/partners/index.html)
