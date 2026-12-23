# ChinaSuuq unified branch

This branch combines the Expo shop, the protected admin controls and the marketplace service. The customer app uses JSON requests to search 1688, Alibaba.com, Yiwugo and Chinagoods. It never displays a marketplace browser. Provider-backed offers require a quote. No accounts, allowances or payment credentials are included.

## Test on one machine

Use Node 24. From this folder run the following.

```sh
npm install --no-audit --no-fund
npm test
node marketplace-config.mjs status
node marketplace-server.mjs
```

The default server listens on 127.0.0.1 port 4173. It ships without the private HTML review, customer test orders, video or local database. Missing accounts return a per-source status and no invented offers. Tests use isolated fixtures. The native integration test imports the actual client in apps/mobile.

## Private pilot

- Set only EXPO_PUBLIC_MARKETPLACE_ORIGIN in the mobile build. Use an approved bare HTTPS origin. Leaving it empty keeps the app in local catalog mode. Native camera, printing and sharing changes require a new development binary.
- Allow POST /api/mobile/session and /api/marketplace/search through the pilot gateway. Keep /internal and /api/review private. Forward Host, preserve native requests without adding browser cookies or Origin, set gateway rate limits and disable sensitive logs. The temporary guest token limits repeated searches. It is not customer authentication.
- Put provider keys only on the server. Mission Control → Settings → API Provider can save API.SH and Apify keys in Supabase Vault via the protected settings endpoint. Key storage is not activation. For the private persistent gateway, the prepared worker Vault retrieval path requires a separately provisioned server-only CS_VAULT_WORKER_TOKEN, the fixed CS_VAULT_WORKER_URL, CS_VAULT_KEYS_ENABLED=true, deployment of the worker endpoint and an operator restart. Do not deploy that endpoint without the private token; env-key mode remains available when Vault mode is off. Start with empty CS_MARKETS, CS_PHOTO_MARKETS and CS_IMAGE_MARKETS. Enable each market only after the account, permissions, listing display rights and remaining free-only allowance are verified. Check Yiwugo commercial authorization separately. Set CS_PUBLIC_ORIGIN before using photos. Only after photo approval, permit the temporary /approved/ JPEG path for provider retrieval. No source photos should be put in analytics, logs or caches.
- Each grant needs explicit confirmation and expiry through marketplace-config.mjs. The operator must verify no overages, recharges or spending are possible. Never assume a quoted free tier is still available. The service shares one local SQLite ledger and one running process.
- The existing web build exports static pages. Its Settings → Marketplaces panel requires a separate server mapping for POST /api/admin/marketplace-usage, using the reviewed handler in api/admin/marketplace-usage.ts on the admin origin. Static hosting alone cannot run the handler. It checks active staff authorization and manage_roles before reading or stopping budgets. A same-host Node service is needed for the internal connection. Configure the same private CS_CONTROL_TOKEN on both servers, 32 random bytes encoded as lowercase hex. CS_CONTROL_PORT defaults to 4173. No browser or Expo setting should contain this secret.
- Sifalo settings are readiness indicators only. Payment preferences are requests. No live gateway is enabled by this branch.

## Before any release

The proposed SQL migration changes the order RPC and revokes the legacy submission path. Coordinate the app and database cutover in staging to avoid breaking older clients or queued orders. Review the prior basket pricing, freight examples and cached images with operations. Test authenticated checkout, photo capture and sharing on real devices. No supplier, payment, database, release or production setup runs as part of these tests.
