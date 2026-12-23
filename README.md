# ChinaSuuq · Unified Market

<img src="apps/web/public/images/logo/chinasuuq-logo.jpg" alt="ChinaSuuq original logo" width="180">

ChinaSuuq is a China-to-Somalia sourcing and logistics platform. One customer experience connects **1688, Alibaba.com, YiwuGo and ChinaGoods** through native keyword, product-link and photo search, with a single basket, quote workflow, logistics tracking and Mission Control.

- Website: [chinasuuq.com](https://chinasuuq.com/)
- Mission Control: [chinasuuq.com/admin](https://chinasuuq.com/admin/)
- Revenue & Profit: [chinasuuq.com/admin/revenue](https://chinasuuq.com/admin/revenue/)
- **Master reference:** [doc.md](doc.md) — brand, business rules, architecture, screens, admin, security, data and release procedures
- [Documentation index](docs/README.md) · [Approved commission rules](docs/REVENUE_AND_COMMISSION.md)

## Current release status

The unified web landing page and Mission Control are live. The $150 merchandise-only cart minimum is enforced by the order backend. The approved whole-cart rates are 8% for $150–$500, 6% for amounts above $500 up to $2,000, and 5% above $2,000. New tier charging requires coordinated mobile/backend release; historical orders retain booked fees. Gross commission is not net profit; Revenue & Profit records actual expenses separately.

The public search client and provider adapters are prepared; external product access remains inactive until the private gateway, provider authorization and budgets are enabled. Cached catalogue content and quote requests remain distinct from verified live marketplace inventory.

The packaged Android release is the signed artifact documented in [apk-manifest.json](apps/mobile/apk-manifest.json), not automatically the latest mobile source. Do not claim new native features are installed until a matching signed build/update is verified. Never re-stamp an older binary to conceal source changes.

## Where to work

| Directory | Purpose |
|---|---|
| `apps/web/` | Public Next.js static-export site and authenticated Mission Control |
| `apps/mobile/` | Expo/React Native unified client: Home, Categories, Basket, Orders, Account |
| `apps/web/supabase/` | Database migrations, Edge Functions, seed/test/audit tooling |
| `services/marketplace/` | Private marketplace gateway, provider adapters, budget and input controls |
| `api/admin/` | Protected server-side admin API handlers |
| `packages/shared/` | Shared TypeScript types, constants and utility contracts |
| `docs/` | Current master references, focused operational guides and historical audits |
| `scripts/`, `.github/workflows/` | Release orchestration and verification |

Old storefront links are compatibility routes to the unified experience, not a second active shop. The authorized **staff-only** supplier browser is a separate manual sourcing tool. Old marketplace references in existing orders, migrations and historical documentation must not be deleted or treated as active public providers.

## Development

Install web/workspace and mobile dependencies separately from the repository root:

```bash
npm ci
(cd apps/mobile && npm ci)
npm run dev:web
# In another terminal:
npm run dev:mobile
```

Use the committed lockfiles. Do not expose Supabase service-role tokens, AI secrets, external provider keys or staff session data in either client. See [doc.md](doc.md) for public configuration, private provider setup and RLS rules; do not paste keys into documentation.

## Verification and releases

```bash
npm run typecheck
npm run build
(cd apps/web && npm run lint && npm run test:unit)
(cd apps/web && npm run verify:schema && npm run verify:contract)
(cd apps/mobile && npm run verify)
node scripts/verify-edge-syntax.mjs
npm run verify:markets
```

Run Playwright against the static web export in an isolated test environment, and test mobile navigation and checkout before a signed release. Review `apps/web`'s `verify:apk` gate independently; genuine mobile source changes require a new signed artifact. See [Mobile Build](docs/guides/MOBILE_BUILD.md) and [doc.md](doc.md). Production uses the root Vercel configuration; origin security headers/redirects belong in `vercel.json`, not dynamic Next.js middleware.

**Never** activate production marketplace providers, publish simulated inventory, alter real payments, or run data-writing tests without the required approval and safeguards. Live Supabase schema and permissions are authoritative. Check them before editing projections, keep old migration history intact, and verify schema/contract snapshots against actual metadata after intentional schema changes.
