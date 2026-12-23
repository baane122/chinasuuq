# ChinaSuuq documentation index

**[Master platform documentation (doc.md)](../doc.md) is the current source of truth for Unified Market.** The [root README](../README.md) is the starting point for developers. Historical decisions and audits remain available for context; they are not current feature or security claims.

## Current reference

| Document | Purpose |
|---|---|
| [doc.md](../doc.md) | Product/business model, exact brand, unified architecture, routes, features, contracts, Mission Control, security and release status |
| [Revenue & commission](REVENUE_AND_COMMISSION.md) | Approved $150 goods minimum, whole-cart commission tiers, finance ledger and coordinated native rollout |
| [Roles & sessions](ROLES_AND_SESSIONS.md) | Role/session implementation reference; verify current grants and schema before changes |
| [Marketplace gateway](../services/marketplace/README.md) | Private provider adapters, review/staging implementation and setup; follow current approved commercial policy in doc.md |
| [Mobile build](guides/MOBILE_BUILD.md) | Expo/EAS build and artifact verification; check current signed manifest |

## Operational guides

- [Payment operations](guides/PAYMENT_OPS_SOP.md): verify money received, not merely a payment screenshot.
- [Shipping checklist](guides/SHIPPING_CHECKLIST.md): consolidation, freight and delivery.
- [Security checklist](guides/SECURITY_CHECKLIST.md): credentials, RLS, untrusted input, staff access and pre-ship review.
- [Live schema contract](guides/LIVE_SCHEMA_CONTRACT.md): query the actual schema and refresh snapshots before relying on new columns.
- [SifaloPay integration](SIFALO_PAY_INTEGRATION.md): a planned/review integration; activation and merchant authorization are separate.
- [Authentication implementation](auth-system-doc.md): supporting details and historical decisions, cross-check current code.

## Historical research, audits and planning

- [Brand/roadmap blueprint](BRAND_AND_ROADMAP_BLUEPRINT.md), [production readiness assessment](PRODUCTION_READINESS.md), and [product planning](PRODUCTS.md) were written before the unified release. They are context, not alternative product specifications or live claims.
- [Audits](audits/) are immutable point-in-time reports. Superseded findings, paths, market names and screenshots remain historical. Do not copy their old account model or legacy storefront architecture into new code.
- Previous versions are recoverable through Git history. Keep existing database migration files, legal commitments, product references and audit evidence. Do not resurrect old UI in production.

## Before changing data or a release

- Inspect live Supabase metadata and RLS. Historical migrations are not proof of today's schema.
- Keep tests isolated from customer records and real FX rates. Updating an active exchange rate can change the active row for that currency pair.
- Keep API keys server-side, and separate saved credentials from actual authorization/activation.
- Verify the downloadable signed APK against its manifest. Do not re-stamp stale app code to make a test green.
- If a current guide conflicts with an approved later decision, follow the current master doc and update the affected guide, rather than maintaining two competing specifications.
