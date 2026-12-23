# ChinaSuuq — approved commission policy and order economics

Owner confirmed on 23 December 2026 that the percentage applies to the entire cart, not progressive brackets. The amounts are USD merchandise only (not freight, duties, delivery, inspections or other pass-through charges).

| USD goods subtotal | Whole-cart rate | Example commission |
| --- | ---: | ---: |
| Under $150 | Not eligible | — |
| $150–$500 inclusive | 8% | $150 → $12; $500 → $40 |
| Over $500 through $2,000 inclusive | 6% | $1,000 → $60; $2,000 → $120 |
| Over $2,000 | 5% | $2,500 → $125 |

The threshold discontinuity is intentional: $500.01 → $30.00; $2,000.01 → $100.00. Round cents once at the subtotal rate.

Mission Control / Revenue & Profit reads the actual order's stored USD charges and payment amounts. Target commission is a separate comparison, never a historical price correction. Internal cost records are protected by a new finance-only row policy, available to active super admins or active staff with the existing payment-verification grant. Enter explicit zero for known zero expenses; unknown cost inputs leave margin unavailable. Order contribution = billed total minus supplier cost, logistics/duties, payment/FX fees, handling/allocated overhead, and credits/refunds not already included in the billed amount. No duplicate deduction of discounts. Delivered + confirmed fully paid + complete cost entries is a separate operational realization indicator, not a statutory accounting assertion. Cancelled, refunded and failed orders need separate review instead of silently counting as earnings.

## Customer checkout minimum and coordinated tier rollout

The backend now refuses a mobile cart below $150 after server-side goods pricing and also rejects under-minimum direct customer cart inserts. Existing records, staff-entered non-cart orders and existing quote conversions remain unchanged. The next mobile build displays the minimum, disables checkout below it and handles the specific server rejection. Tier charging remains separate.

The signed mobile app and deployed order RPC still use the earlier configured flat rate. The existing reviewed prototype uses a bulk quote rule at $2,000 and is disabled. Do not turn it on blindly; its freight/payment behavior differs from the released app. Do not edit the old scalar fee or retroactively change stored amounts.

For the next signed app release, introduce an explicitly versioned tier checkout contract, backed by server-calculated merchandise and verified pricing, with preview and submit sharing the identical integer-cent or numeric-rounding formula. Preserve existing authentication, active-account checks, idempotency, manual-payment verification and any genuine bulk availability review. New client must block invalid/sub-minimum carts and display the exact agreed fee before sending the order; old clients must not silently submit at a different rate. Validate $149.99, $150, $500, $500.01, $2,000, $2,000.01, higher carts, CNY conversion, offline retry, and no freight commission. Do not activate charging until matching app and backend have been verified together.

### Offline cart recovery and release safety

The next mobile source retains a definite $150 server rejection as a bilingual Review cart state rather than retrying it forever. Original selections remain visible, with an explicit route to search again or open the current basket. A timeout is not a policy rejection: each queued retry checks the original account and reference first; a successful existing order retains its original server price and status. A failed reconciliation read stays queued. The signed app must be rebuilt/updated before advertising these client behaviors. The release still needs a transaction-locked server idempotency contract for concurrent/ambiguous retries before enabling the new tier checkout, including foreign reference collisions and old-client compatibility. No old order is repriced.
