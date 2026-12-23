# Local checkout and search rehearsal

> Historical payment/quote simulation. Use the [current approved commercial policy](../../docs/REVENUE_AND_COMMISSION.md) for business decisions. This rehearsal is not live checkout.

Requires Node 24.2 or newer in the Node 24 release line. Run these commands inside `services/marketplace`. Install the Sharp dependency with `npm install --no-audit --no-fund` for the full test suite. No accounts or secrets are required.

```sh
node review.mjs
node --test *.test.mjs
```

The first command starts a short-lived server on a random loopback port. Its built-in client requests each route using generated test identities. It closes the server, reopens the same SQLite file, replays the payment notice and checks that one $162.00 simulated debit remains. It then stops and deletes the temporary test database. A successful run prints `Offline review`, one journal entry for `CS-1` and empty provider usage. A status of `paid` in this run describes test data only.

The second command runs the full suite of unit, contract and loopback tests. The fixture has no live mode, remote fetch implementation, merchant account or external provider connection. It never opens checkout in the browser. It is separate from the HTML preview.

## What the rehearsal checks

- The guest searches in Somali and finds an approved first-party catalog item. Only the administrator sees the provider ledger.
- A mobile product link matches a synthetic 1688 listing by its exact source ID, 123. Another marketplace with the same number returns a quote prompt. A four-market photo comparison returns only the local 1688 item and spends no allowance.
- The trusted server computes 12 units at $12.50 each, checks minimum quantity and availability, then applies the $12 service fee. Requests with a replacement price, incorrect owner or stale quote fail before the mock checkout opens.
- The payment return and signed webhook race safely through the same ledger. The merchant lookup, amount, order ID and transaction checks use simulated responses. An unexpected settlement amount aborts the entire SQLite transaction. Repeated refund events create one review entry.
- Default search runs locally. An optional test case uses a single simulated photo match and a 200 micro-USD reservation. Guests cannot spend it. If a plan is paid, has a paid balance, permits overages or recharging, has unknown caps or lacks recent free-only evidence, the review refuses external discovery. No provider is contacted, even in the simulated allowance test.

## Before any live rollout

Keep the fixture out of public servers. It uses sample orders, synthetic identities, local session tokens and a test-only SQLite schema. Its amount journal is durable across the simulated restart, then discarded. Use a private shared transactional database, authenticated customer sessions and independently obtained billing evidence for real operations. If trustworthy free-tier evidence or hard account limits are unavailable, keep search local. Actual merchant processing fees and settlement eligibility are unverified. Keep checkout in review until the payment provider, business controls and secure secret configuration have been verified separately. The adapter notes in `README.md` describe these integration points.
