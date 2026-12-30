# ChinaSuuq — Unified Market · Product & Engineering Handbook

<img src="apps/web/public/images/logo/chinasuuq-logo.jpg" alt="ChinaSuuq original logo" width="180">

**Version:** Unified Market 1.0.0
**Purpose:** One source of truth for the product, commerce policy, design system, architecture, Mission Control, and release procedure.
The 30 December 2026 mobile release is based on `17b5c05`. The earlier engineering audit covered `8ca20430dbc50268ca35233814f7c446da28d2e8` on 23 December 2026.

| Entry point | Location |
| --- | --- |
| Public website | [chinasuuq.com](https://chinasuuq.com/) |
| Staff operations | [Mission Control](https://chinasuuq.com/admin/) |
| Revenue desk | [Revenue & Profit](https://chinasuuq.com/admin/revenue/) |
| Android download | [Current signed APK](https://chinasuuq.com/app/chinasuuq.apk) |
| iPhone test | [Open Market 06 in Expo Go](https://chinasuuq.com/app/ios/market-06/) |
| Source & docs | [README.md](README.md), [documentation index](docs/README.md) |
| Supabase | Project `athkmrvsaijwgsyvwrbp`; Postgres, Auth, RLS, Edge Functions |

## 1. Product vision and business model

ChinaSuuq is a **China-to-Somalia sourcing and purchasing service**, not four independent stores and not a seller-registration platform. It connects Somali customers and resellers to Chinese merchandise while providing a single bilingual experience and coordinated procurement, quality checks, consolidation, freight and delivery. We earn from the agreed sourcing commission and any separately disclosed, verified service revenue. Third-party marketplace listings are indications until availability, variant, MOQ, price, source rights and delivery terms are confirmed.

### One product, four sources

| Source label | Canonical unified search ID |
| --- | --- |
| 1688 | `1688` |
| Alibaba.com | `alibaba` |
| YiwuGo | `yiwugo` |
| ChinaGoods | `chinagoods` |

- A unified search accepts keywords, a product URL or a customer-consented product photo, with an optional source filter. Customer-facing results carry source, price currency and provenance. Customers should not open a separate marketplace app or sign in to each marketplace to use this unified experience.
- Curated/local catalogue browsing and requests can operate without external provider calls. If a source is unavailable, offer a transparent quote/request flow rather than a fabricated offer.
- External marketplace leads are not stock-confirmed, orderable SKUs. Staff confirm supplier ownership, variant, quantity, MOQ, price, freight and resale/media rights before quotation or catalogue publication. Do not promise upstream buyer protections that ChinaSuuq cannot deliver.
- No seller-account onboarding or seller dashboard: the platform is managed by ChinaSuuq operators. Old source IDs, stored orders, source URLs, and compatibility mappings remain readable where required; they are not current public entry points. Taobao and $1 Dollar Store metadata are retained only for historical recognition and genuine staff-only manual supplier work, not public unified search/discovery.
- No new public product pages: the primary website introduces the unified mobile experience and directs customers to the app, quote, WhatsApp or tracking. The native app hosts the actual shopping experience.

### Customer journey

1. Discover merchandise via Home, Categories, curated trends, keywords, photo or link.
2. Choose variant and quantity, check MOQ and availability, and build one basket across sources.
3. Review merchandise subtotal and commission. Freight, duties and other services are shown separately. Invalid/unverified goods require a quote.
4. Sign in to submit an order or explicitly request a quote. WhatsApp handoffs prepare a draft; the customer chooses whether to send it. A draft is not an accepted order, payment, or booking.
5. Staff review the supplier and costs, issue a quote if required, and verify payment evidence before purchasing.
6. Staff receive, inspect, consolidate and assign warehouse packages to shipments, and record actual tracking events. Customers see the real order lifecycle, rather than a fabricated transit stage.
7. Confirm delivery, reconcile any refunds or unresolved items, and record actual costs; evaluate profit in Mission Control.

**Languages:** English and Somali. Keep translated labels and error messages aligned; do not persist untranslated source text as the customer-facing final description without review. Support: [WhatsApp +86 152 7707 4143](https://wa.me/8615277074143) and `support@chinasuuq.com` (current source defaults; check that configured contact remains valid).

## 2. Commercial policy — merchandise minimum, commission and profit

The owner confirmed a whole-cart commission on **USD merchandise only** on 23 December 2026. It is not a marginal/progressive rate.

| Cart merchandise subtotal | Agreed whole-cart rate | Example commission |
| --- | ---: | ---: |
| Under $150.00 | Not eligible | Checkout blocked |
| $150.00–$500.00 inclusive | 8% | $150 → $12; $500 → $40 |
| $500.01–$2,000.00 inclusive | 6% | $1,000 → $60; $2,000 → $120 |
| $2,000.01 and above | 5% | $2,500 → $125 |

**Formula:** validate the server-calculated merchandise subtotal; select exactly one bracket and round the subtotal × percentage once to cents. The discontinuity at bracket boundaries is intentional as instructed ($500.01 → $30.00, $2,000.01 → $100.00). Shipping, duties, inspection, repacking and other pass-through costs cannot help meet the minimum and do not earn this commission.

**Release truth:**
- The production backend now enforces the $150 minimum on new buyer carts, after server pricing and excluding freight or extras. It protects direct customer cart inserts as well as the existing mobile-order RPC. Historical orders, manual staff non-cart orders and existing quote conversions are preserved.
- The target brackets are implemented in the live Revenue & Profit desk, but the current signed native application and its deployed order RPC still use the previous flat fee. Do **not** claim that customers are already charged 8/6/5 or change the legacy flat rate blindly.
- Before switching customer charging, create and verify a versioned checkout contract with the exact rates, a shared preview/submit rounding policy, and transactional same-owner reference idempotency. The prior private pricing prototype's $2,000 negotiated quote behavior is not the agreed commission policy.

### Revenue & Profit

Live at `/admin/revenue/`. The desk compares historical **booked** commission and **target** commission, and records actual costs per order in USD. Historical charges do not get recalculated. Finance access requires an active super-admin or active staff with the existing payment-verification authorization. Costs are stored separately in `order_profit_costs`.

Operational contribution = billed total − actual supplier cost − separately entered freight/logistics/duties − payment/FX fees − handling/allocated overhead − credits/refunds not already deducted. Record an explicit zero for a known zero cost; unknown costs leave profit unavailable. Use delivered + confirmed fully paid + complete costs as a realization indicator, not audited financial statements. Cancelled, refunded and failed orders require separate review; never represent unpaid merchandise turnover as earned profit. Export reports and reconcile against receipts before business decisions. See [REVENUE_AND_COMMISSION.md](docs/REVENUE_AND_COMMISSION.md).

### Freight, exchange rates and payments

- Air and sea are the released shipping options. The current mobile estimator (`apps/mobile/src/lib/shipping.ts`) has illustrative China-to-Somalia defaults: air $8.50/kg, minimum $15, 7–14 days; sea $2.20/kg with 10 kg minimum chargeable weight and $25 minimum charge, 25–35 days. These are estimates tied to the installed version, **not guaranteed rates or arrival dates**. Actual supplier location, carton measurement, volumetric weight, route, dangerous goods/handling and destination must be verified. In the released model, international shipping is paid on arrival; confirm actual terms in the quote.
- Settings may hold other staff-reference freight estimates. Do not imply saving a reference rate automatically changes customer checkout. Unknown weight must not generate a firm freight price.
- Display CNY and USD using validated dated FX. Keep the original currency and rate with any quote/order. `fx_rates()`, `apps/web/src/lib/fx.ts`, and mobile `exchange.ts` are the money paths to review before changing conversion. Reject implausible values; a default is not a verified live rate.
- Payment method selections (ZAAD, eDahab, EVC Plus, Premier Wallet, Sahal, bank transfer and WhatsApp arrangements) are customer preferences, not payment confirmations. Existing manual verification is the operational path. Sifalo Pay hosted/wallet adapters are separate sandbox/staging readiness code; no live automated payment is enabled. Never collect PINs, OTPs or raw card details in the app. A return URL cannot mark an order paid; reconcile verified evidence before purchase.

## 3. Brand, UI and content

Preserve the approved orange ChinaSuuq visual identity: bright lively orange, warm off-white/peach, dark typography. Do not substitute another logo, green brand scheme, harsh black backgrounds or inconsistent banner artwork. Green is reserved for semantic success/WhatsApp; shipping may use a method accent. The current implemented design tokens are distinct variants of the same brand, not a claim that every hex is already identical:

| Role | Web / shared base | Unified mobile |
| --- | --- | --- |
| Primary orange | `#FF5A0A` | `#FF690F` |
| Secondary/lighter orange | `#FB923C` | `#FF9B48` |
| Active/dark orange | `#E84400` | `#AE4104` |
| Warm white | `#FFFCF8` | `#FFFCF8` |
| Soft peach | `#FFF3E9` | `#FFECD9` |
| Surface | `#FFFFFF` | `#FFFFFF` |
| Primary ink | `#111111` | `#191816` |
| Border | `#E9E5E1` | `#EEE5DC` |
| Success / warning / error / info | `#12B76A` / `#F79009` / `#D92D20` / `#2970FF` | same |

**Sources:** `apps/web/src/app/globals.css` Tailwind v4 brand/warm/admin CSS variables; `packages/shared/constants.ts`; `apps/mobile/src/lib/constants.ts` and `theme.ts`. Choose the channel's tokens; any decision to harmonize numeric shades must be deliberate and checked for contrast, brand and both released apps.

**Logo and assets:** website header uses `apps/web/public/icons/chinasuuq-96.png` and the ChinaSuuq wordmark; Mission Control uses `apps/web/public/icons/chinasuuq-192.png`. Website metadata points to `apps/web/public/images/logo/chinasuuq-logo.jpg`. Mobile `BrandSignature.tsx` uses `apps/mobile/assets/images/logo.jpg`; Expo uses the existing `icon.png`, `adaptive-icon.png`, `splash.png` and `favicon.png` in that same directory. Do not delete active assets or change the logo shape/aspect ratio. Native icon/splash/background changes require a compatible rebuild, not a web-only deploy.

**Design language:** Inter typography; warm, rounded elevated cards; uncluttered mobile-first screens; no misleading status/placeholder numbers; staff semantic surfaces with light/dark support; smooth purposeful feedback and reduced-motion fallback; accessible labels, focus, error/retry states and touch-friendly controls. Test mobile width 320px, typical phone, and desktop. Admin banner/landing editors should validate images, schedules, translations and publish state rather than overwriting live content invisibly. Real local photography and graphics are preferred; previews should not imply supplier availability or verification.

## 4. Repository map and ownership

```text
chinasuuq/
├── README.md                       # overview and quickstart
├── doc.md                          # this authoritative handbook
├── docs/                           # targeted guides, audits, release notes
│   └── REVENUE_AND_COMMISSION.md
├── apps/
│   ├── web/                        # Next.js static export, public site + Mission Control
│   │   ├── src/app/(public)/       # landing, info, quote and track
│   │   ├── src/app/admin/          # login and protected routes
│   │   ├── src/components/         # landing, admin and shared UI
│   │   ├── src/lib/admin/          # operational reads, writes, permissions and business logic
│   │   ├── supabase/functions/     # Deno Edge handlers and shared authorization
│   │   ├── supabase/migrations/    # historical and additive database migrations
│   │   ├── scripts/                # live schema/contract snapshots, build and verification gates
│   │   └── public/                 # approved images, logo, icons and signed APK
│   └── mobile/                     # Expo SDK 58 / React Native 0.88 / Expo Router
│       ├── app/                    # auth, tabs, search, product, basket, orders, account and support
│       ├── src/lib/                # marketplace client, pricing, currency, order state
│       ├── src/db/                 # authenticated local-first repository
│       ├── src/store/              # cart/auth Zustand stores
│       ├── src/components/         # mobile UI
│       ├── assets/                 # app design and brand assets
│       ├── scripts/                # mobile regression verification
│       └── apk-manifest.json       # exact published APK provenance
├── packages/shared/                # reusable plain TypeScript types/utilities
├── services/marketplace/           # private Node gateways, quote-only search, isolated tests
├── api/admin/                      # admin gateway control handler (private runtime required)
├── scripts/                        # repository verification / role and Edge syntax checks
├── .github/workflows/ci.yml
└── vercel.json                     # static web release, redirects, security headers
```

Root npm workspaces are `apps/web` and `packages/*`; mobile and private marketplace service have their own install context. Use one `main` source-of-truth history. Do not retain another full storefront implementation or duplicate an existing admin workflow. Keep compatibility aliases and provenance needed by current APK customers, shipping reports, order history and live DB functions. Thin old URL shims may route visitors into the single unified search; no duplicate legacy consumer implementation is maintained. Retire unused files only after source/reference audit and tests; old records and migrations remain as historical evidence and are not a deletion target. Avoid generated `node_modules`, build output, temporary data, screenshots, local credentials and duplicate releases in Git.

## 5. Architecture and data flow

```text
Customer browser -- static public pages / quote / tracking
                    |
Mobile app ---------+--> Supabase (Auth + Postgres + RLS)
  catalog / cart         | orders, line items, payment evidence, quotes
  private device cache   | warehouse packages, shipments, tracking, content
                         |
Mission Control ---------+--> privileged Edge Functions for protected operations
                         |
Mobile unified market search --> separately deployed private HTTPS Node gateway
                                  --> approved provider adapter + allowance ledger
                                      [external lookup disconnected until authorized]
```

**Web:** Next.js 16.2.12, React 19, Tailwind v4, Framer Motion, Zustand and Supabase JS. `output: "export"` produces `apps/web/out`; do not depend on a dynamic Next route on static hosting. Public website surface: `/`, `/about/`, `/business/`, `/help/`, `/how-it-works/`, `/quote/`, `/shipping/`, `/track/`. Legacy marketplace URLs redirect to unified landing/quote, and old product/catalog paths enter the landing or quote flow; no retired storefront remains. Mobile-first navigation directs buyers to the download, quote and tracking. `/admin/login/` gates staff access. `/admin/marketplaces/` is a compatibility redirect to Unified search, not a second operating console.

**Mobile:** Expo SDK 58, React Native 0.88, Expo Router, Zustand, AsyncStorage/SecureStore and Supabase JS. Five customer tabs: Home, Categories, Basket, Orders, Account. Unified search lives at `/search` (keyword/photo/link), product detail `/product/[id]`, basket/checkout `/cart` and `/cart/checkout`; order detail, tracking, receipts and saved customer preferences have separate routes. Home consumes published mobile content and approved trending selections; order history, status and notifications use user-scoped data, not public mock rows. All current customer marketplace links lead directly to unified `/search`. The legacy marketplace deep link is a thin compatibility shim, not another shopping flow. Genuine staff-only marketplace browsing remains at /staff/browser/[marketplace] for manual supplier capture/session work; it is permission-gated and separate from public discovery. The four native public search IDs and labels are centralized in apps/mobile/src/lib/marketApi.ts. Staff host/entry validation lives in apps/mobile/src/config/marketplaceRegistry.ts; staffMarketplaceCatalog.ts is internal staff metadata, not another public storefront. Retained WebView/helper assets and Taobao/$1 metadata are internal or historical; do not expose them as customer sources.

**Data split:** Supabase holds the authoritative shared business records and RLS; the device keeps local offline UI data and queued drafts scoped to its authenticated owner. The authoritative server must recalculate submitted amounts and enforce active-account and policy checks. A row that does not exist or cannot be read is distinct from a real empty, unpaid or zero-value state.

## 6. Mission Control — operating guide

A single admin console connects the website, application content, commerce, fulfilment, customer operations and authorized settings. Responsive shell, permission-aware actions, retries, accessible interactions, clear loading/empty states; avoid a separate page for the same job. Routes below refer to the web console, not native customer screens.

| Desk | Route | Operator job and caveat |
| --- | --- | --- |
| Dashboard | `/admin/` | Real operational summary, alerts and linked work; unavailable values remain unavailable. |
| Work queue | `/admin/queue/` | Review outstanding sourcing/orders; direct links to underlying records, not a separate source of truth. |
| Mobile home | `/admin/mobile/` | Edit and publish approved banners/home content; preview app appearance in EN/SO. |
| Unified search | `/admin/market-search/` | Manage four source capabilities and readiness, controlled budgets/usage when a private runtime is configured. Not a live scraper or a source of verified supplier stock. |
| Website studio | `/admin/landing/` | Edit landing content with preview/publish guard. |
| WhatsApp templates | `/admin/whatsapp/` | Manage localized draft templates; customer/staff chooses to send. |
| Customers | `/admin/customers/` | Customer profiles, notes and record follow-up; do not expose unnecessary PII. |
| Products | `/admin/products/` | Approved catalogue and source provenance; create/edit/publication, quantity/variant/image checks. |
| Trending | `/admin/trending/` | Curate/pin native home items, see recent activity and previews; distinguish sourced curation from real customer actions. |
| Orders | `/admin/orders/` | Review actual submitted orders, customer and line-item references, allowed status changes. |
| Payments | `/admin/payments/` | Check evidence and reconcile payment amounts/status through authorized actions. |
| Revenue & profit | `/admin/revenue/` | Actual/target commission and private cost ledger; finance-only authority, incomplete costs stay unknown. |
| Quotes | `/admin/quotes/` | Build supplier-verified offer, separate fees/expenses, preserve quoted amounts on accepted orders. |
| Sourcing | `/admin/sourcing/` | Triage source inquiries, request review and convert only after confirmation. |
| Warehouse | `/admin/warehouse/` | Receiving, inspection, consolidation, packages and shipment assignment. |
| Shipments | `/admin/shipments/` | Real manifests, status, ETA exceptions and linked orders; no automatic delivery claim from an internal edit. |
| Activity log | `/admin/activity/` | Audit log and date/source filters; no fake actions or unauthorized edits. |
| Notifications | `/admin/notifications/` | Compose/review audience, preview localized inbox, filter history. Draft/save is distinct from sending. |
| Staff & Roles | `/admin/staff/` | Actual accounts, roles/grants, active/inactive status, session controls; never elevate permissions silently. |
| Settings | `/admin/settings/` | App & Website, General, Currency, Shipping, System Health, API Provider. Rate history at `/admin/rates/` remains available through Currency. |
| AI Copilot | `/admin/ai/` | Aggregate operational assistance and localized draft composition, not autonomous order/payment writes. Provider errors are explicit. |

Important support boundaries:
- Settings' health page checks real HTTP/DB/publication/API metadata; not full native device telemetry or a guarantee that providers are activated. Mark unconfigured and unreachable separately.
- Direct staff CRUD must preserve existing guards, audit triggers, customer tracking and record integrity. Do not build blanket delete/unrestricted role actions behind a nice UI.
- Dashboard figures are measured operational state, not inferred sales of third-party suppliers. Render data absence honestly.
- Provider settings accept protected key replacement, presence/masked metadata and explicit tests. No raw key appears in browser responses, CSV, mobile bundles or logs.

## 7. Unified marketplace integration

Current code paths: mobile `apps/mobile/src/lib/marketApi.ts`, `apps/mobile/app/search/index.tsx`; private Node service `services/marketplace/marketplace-server.mjs`, source configuration/adapters, link parser, validation, photo vault, quote-only search and allowance ledger; see [services/marketplace/SETUP.md](services/marketplace/SETUP.md) for deployment details, treating any previous prototype terms as historical.

| Request | Contract |
| --- | --- |
| Local catalogue | Approved published records; no provider charge. |
| POST `/api/mobile/session` | Limited opaque guest token; not a logged-in customer or staff identity. |
| POST `/api/marketplace/search` | Validated keyword/link/photo payload and market ID; at most four bounded source results; source state, currency and indicative prices. |
| Provider-backed leads | Quote/request review only until supplier availability and exact-price approval. |
| Admin usage/stop | Private authenticated staff control handler under `api/admin/` with role/grant checks; a static web export alone cannot serve the private gateway. |

`EXPO_PUBLIC_MARKETPLACE_ORIGIN` is only a bare approved HTTPS origin. Leave it unset when gateway is not commissioned; the mobile client reports not configured rather than simulating live results. Provider keys, actor limits, account rights, consent and storage stay server side. API.SH and Apify credential editors are deployed into Mission Control's protected API Provider tab; worker retrieval source is prepared but the private worker endpoint/token, persistent gateway, approved source scopes and verified allowances are not activated.

**Activation checklist:** verify accounts/current free-only limits and written commercialization/display rights (especially YiwuGo); select exact approved adapters and actor revisions; enforce rate limits, allowlisted URLs, photo consent, private ownership and safe media processing; initialize a durable ledger and bounded shared cache; test spend reservations and provider refusal; explicitly authorize each source and entitlement. No auto-upgrade/paid fallback, arbitrary external image fetching, exposed secret, unrelated private customer data, or unreviewed provider result becomes an order. Future paid providers are an option after a separate business approval, not a current activation.

## 8. Database, pricing integrity and security

**Database truth rule:** live Supabase metadata is authoritative. Old base migrations do not guarantee live columns or functions. Before adding/removing a reference, query the precise schema, views, grants and RPC signatures, refresh `apps/web/scripts/schema-snapshot.json` and `contract-snapshot.json` using real metadata, and run verification. PostgREST can fail an entire read on a missing column. Never solve a client mismatch by broadening RLS.

| Domain | Examples of durable entities |
| --- | --- |
| Identity and access | `profiles`, `staff_profiles`, permission grants and Auth |
| Discovery/catalogue | `source_products`, published curation/content, source IDs |
| Commerce | `orders`, normalized `order_items`, `sourcing_requests`, `quotes`, `quote_items`, `payments` |
| Fulfilment | `warehouse_packages`, `shipments`, tracking events |
| Finance | `order_profit_costs` with dedicated finance policy |
| Operations | `admin_audit_log`, `notifications`, `queue_dismissals`, settings and exchange rates |

The customer role accesses own authorized data; staff/admin/super-admin use protected roles and explicit granted actions. `profiles.role` and staff status/grants are checked server-side. Seller accounts are not a product role. Browser route guards are UX, never the data authorization boundary. RLS policies, active account checks, server role verification, restricted RPC execution and service-role-only operations enforce trust. Keep old SQL migration history and data; write additive reviewed migrations with rollback/reconciliation instead of replacing production tables.

Critical deployed changes: `20261223054730_order_profit_costs.sql` adds the finance-ledger policy and access function; `20261223055135_customer_cart_minimum_150.sql` enforces the cart floor without rewriting historical orders. The old internal order implementation remains non-executable by clients; the public wrapper checks authentication/ownership. New checkout versions must validate source, items, MOQ, currency, price, account, minimum and exact consent before writing; same reference and committed invoice amounts are immutable under safe retries.

**Edge functions and secret handling:** `apps/web/supabase/functions/` contains AI chat/proxy/settings/test, translation/vision/extraction/image, product import/enrich, cart validation, payment reconciliation, marketplace credential/session/worker code. A source directory's existence is not proof of deployment. Use JWT verification and explicit active/authorized roles on each protected handler; allowlist provider origins and model endpoints; do not follow redirects with credentials. AI global/task provider metadata and protected key replacement are server-managed; AI credential tables and marketplace Vault storage never disclose stored secrets to clients. Marketplace worker key access is private service-only, not an Expo environment variable. Public Supabase URL/anon key has intentionally public scope; access is controlled by RLS. Never include service role keys, access tokens, provider credentials, Expo signing material, real passwords, private customer data or production exports in source/docs.

## 9. Offline behavior and lifecycle

The user can keep browsing local/approved data on weak connections. Offline basket/queued requests are tied to the initiating authenticated account. No offline receipt claims the server accepted an order. Transport timeouts and invalid/conflicting price policy rejections are different.

The latest **source** includes an explicit bilingual Review cart state for definite minimum rejection; keeps original selections and offers an explicit way to search again/open the current basket. A timeout remains unknown and is reconciled by the original buyer and reference before any retry. A previously accepted order retains its exact server amounts and status. A failed reconciliation read stays queued. Do not generate another reference to force a duplicate submit. Test old unsent below-minimum drafts, FX crossing the threshold, user/session changes and transient failures. These client behaviors require a signed/compatible release to reach customers; they are not installed-app verification. Complete transaction-locked server idempotency for concurrent ambiguous retries before activating exact tiers.

Buyer-visible order status follows confirmed operational truth: submitted/pending, confirmation/payment review, purchasing, warehouse/inspection, consolidation and shipment/delivery as recorded. Keep actual statuses from the schema rather than inventing additional enum values. Cancels/refunds need reconciliation; internal package changes do not automatically mean delivered, paid or notified. Use explicit user confirmation for payment and WhatsApp sending.

## 10. Development, verification and release procedure

Use the root lockfile for web/shared and separate mobile lockfile. Node 22 for the standard CI, Node 24 for the private marketplace service. Commands are from the repository root unless specified.

```bash
npm ci
npm run dev:web
npm run build
npm run typecheck
npm run lint
(cd apps/web && npm run test:unit)
(cd apps/web && npm run verify:schema && npm run verify:contract)
(cd apps/web && npm run test:e2e)
(cd apps/mobile && npm ci && npm run verify)
(cd apps/mobile && npm run tsc)
(cd services/marketplace && npm install --no-audit --no-fund && npm test)
node scripts/verify-edge-syntax.mjs
npm run verify:markets
```

The web `verify` suite also checks APK freshness, joins, AI client, tracking and admin guardrails. The APK freshness failure is meaningful whenever native source has changed but the signed binary has not. Do not omit the gate or restamp the manifest with a different digest to make CI green. Legacy test scripts retained only for compatibility are not an active public browsing feature. Update tests with removed dead modules, but preserve behavior and safeguards. Keep Edge syntax validation with the TypeScript parser; Deno dependency/type checking is a separate gate, not proof of deployed service availability. Tests with synthetic data do not prove live signed-in CRUD/provider access.

### Website release

1. Inspect exactly changed files; review secrets, route changes, old links, static export and error states. Run relevant local tests plus full typecheck/lint and phone/desktop audits.
2. When a DB change is necessary, validate live contract and isolated RLS/migration tests first; apply only approved narrow changes. Verify exact active/deployed function versions and grants. Refresh snapshots.
3. Commit on the proper branch, review diffs and push without force. Vercel builds the static export from the root config. Verify exact ready commit at `chinasuuq.com` (not just a preview host), route status, login redirects, public tracking and relevant authenticated workflows without changing real customer records.
4. Do not publish source-only changes as a new signed app. Keep the old verified APK available until its replacement is verified. Use explicit rollback/release records; never retrospectively change manifest checksums to match source.

### Android / iOS release

The signed Android release is **1.0.0 build 9**, package `com.chinasuuq.app`, source `17b5c051f2022a6416cd630d65472c9f24193455`, size 63,416,481 bytes. The EAS project and build profiles are in `apps/mobile/app.json` and `apps/mobile/eas.json`. The exact build ID, checksum, source digest and ZIP entry count are in `apps/mobile/apk-manifest.json`.

Git stores the signed APK in three parts of a single gzip archive under `apps/web/release/`. The web build and `npm run verify:apk` restore the file to `apps/web/public/app/chinasuuq.apk` and verify its size and SHA-256 offline. The website serves one uncompressed APK. If an existing local APK differs, set it aside before restoring a checked-in version. Keep all private signing material out of the repository.

Next required release:
- Finish exact tier checkout contract, same-owner transactional idempotency, version compatibility and quote/manual payment behavior; keep old clients’ charges unchanged until the new contract is verified.
- Run real device checks for Home, published banners, search local/disconnected state, camera/photo permission and consent, basket $150 floor, checkout and offline recovery. Verify new rates at all boundary amounts and on both English/Somali screens. Check signed-in customer vs admin authorization.
- Build via authorized EAS account; verify platform/version, artifact checksum, source commit, installability and runtime/channel compatibility. Existing Expo credential approval/build issues must be resolved through the authorized account, not hidden by marking newer source as built.
- Only after a verified signed artifact is matched to the exact bundled source, replace `apps/web/public/app/chinasuuq.apk` and stamp its provenance using `npm run apk:stamp` with the actual build details. Commit the three archive parts that the stamp command writes along with the manifest. Run `npm run verify:apk` and confirm the deployed download matches the signed artifact. Do not claim TestFlight or iOS store publication until confirmed.
- OTA delivery alone cannot prove all already-installed clients have updated. Introduce backwards-compatible rollout gates before billing changes.

## 11. Release snapshot and outstanding priorities

| Capability | State at audited baseline |
| --- | --- |
| Unified public website, operational Mission Control | Live; broad operational refresh verified, revenue route confirmed at `4095176` |
| Finance-only revenue ledger, $150 server floor | Live; legacy charges preserved |
| Mobile curated browsing, source-linked search and app UI | Build 9 includes guest search, cart minimums, optional WhatsApp and sign-in keyboard fixes |
| Mobile banner/WhatsApp controls and minimum/review client updates | Source implemented/tested; verify actual signed next build before promising installed behavior |
| Exact 8/6/5 customer charges | Target reporting live; **checkout switch not yet deployed** |
| API.SH, Apify credential storage and settings | Protected editor deployed; storage is not activation |
| Marketplace live provider results | Guest keyword and consent-based photo search on 1688, Alibaba.com and ChinaGoods use the shared free allowance. YiwuGo remains catalogue only. |
| Sifalo automated wallet/payment | Sandbox/prototype only; no live settlement claimed |
| QA | Cleanup: 208 web unit tests and two isolated storefront browser regressions passed; full mobile verification, the four-source consistency check, and 24 Edge TypeScript source parses passed. Earlier finance CRUD fixture passed. Actual signed-in live CRUD and native installed behavior require separate release tests. |
| iOS testing | Open Market 06 runs in Expo Go. No TestFlight or App Store release is claimed. |

Do not create a second marketplace platform. Remove stale user-facing routes, assets and duplicated code only after proving they have no current or compatibility callers; preserve old IDs/records/migrations and safe historical reads. Keep this handbook and the targeted [docs index](docs/README.md) synchronized with each approved business and technical change. If a status conflicts with a dated audit or prototype, use the current source and verified release evidence rather than advertising readiness.

### Operational checklist for every feature

- Does this serve the unified buyer experience or a real Mission Control job?
- Does it use the existing brand, bilingual UX and approved logo/assets?
- Are roles, data ownership, currency, amounts and external provider rights checked?
- Does an unavailable network or incomplete record remain honest and actionable?
- Are the website, backend and signed mobile releases measured separately?
- Are tests, migration history, source references and this document current?
