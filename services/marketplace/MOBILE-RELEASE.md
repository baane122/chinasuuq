# ChinaSuuq marketplace release

The staff pilot and the native search gateway are separate services. This branch prepares the gateway for private testing. It grants no credits and starts no build.

## Host

Run one persistent Node 24.12+ process from `services/marketplace` on a private host. Install the package dependencies including sharp. Use a private, persistent directory for `CS_DATA_DIR`. The SQLite reservations, guest sessions and temporary pictures require one process. Put an HTTPS reverse proxy on the same host. Preserve Host. Use a 100 second upstream timeout and a request limit of 1,400,000 bytes. Rate limit sessions and searches at the edge. Disable body logging and URL logging for temporary pictures. Expose only these routes.

- POST /api/mobile/session
- GET /api/mobile/photo-markets
- POST /api/marketplace/search
- GET and HEAD /approved/ followed by a 43-character URL-safe token and .jpg

Keep admin, control and review routes private. Do not enable request caching. Keep the mobile keychain and public environment free of provider credentials.

## Settings

- Set CS_APIFY_ONLY=true. Supply APIFY_TOKEN in the server's protected environment or use the existing vault worker. API.SH is unnecessary in this mode.
- Set CS_PUBLIC_ORIGIN to the exact gateway HTTPS origin. Use the same origin without paths for EXPO_PUBLIC_MARKETPLACE_ORIGIN in the intended Expo build environment.
- CS_MARKETS, CS_PHOTO_MARKETS and CS_IMAGE_MARKETS are separate comma-separated permission lists for queries, uploads and listing images. Start empty. Add only authorized markets. Recognized names are 1688, alibaba, chinagoods and yiwugo. YiwuGo additionally requires CS_YIWUGO_WRITTEN_PERMISSION=confirmed after written authorization.
- Start with no grant. The Node ledger is independent of the staff pilot. Stop or reduce other allocations before assigning a portion of the existing free budget. Check the current free plan, cycle and remaining balance. Use the operator-only grant command in marketplace-config.mjs with the approved amount in millionths of a dollar and an expiry before the cycle end. Never reset the ledger to renew a grant.
- Run npm start. Check node marketplace-config.mjs status. When using vault credentials, the CLI only sees environment keys. Confirm actual readiness with the mobile check below.

## Verify before distribution

Run npm test in this package. With the build environment loaded, run node check-mobile.mjs. It checks the session and available photo routes without sending a photo or running a paid lookup. Set CS_CHECK_PHOTO_MARKETS to the expected subset when appropriate.

Test a private build on a phone. Check keyword search, a known exact ID and a consented nonpersonal product photo for each authorized market. Verify cancellation, offline fallback and exhausted allowance. Search photos expire within two minutes on this host and are released when the request completes. Providers may keep their own copies. Review provider retention and customer disclosures before enabling uploads. For ChinaGoods, only exact matches from this session's two-minute cache resolve automatically. Other links require a quote review.

Stop new requests at the proxy and run node marketplace-config.mjs stop apify to stop the mobile allowance. The Mission Control stop button controls the staff pilot separately. No store submission or public release is included.
