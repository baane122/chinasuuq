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

## Mobile checkout and quotes

The updated cart, checkout, WhatsApp drafts and PDF quotes use the same goods-only fee schedule. The app converts CNY at the cart exchange rate and rounds the combined goods subtotal to cents. It passes only that amount to the server. The server applies the whole-cart percentage and returns a fee in cents. It uses cumulative rounding so each line contributes the right number of cents to the total. Displayed unit prices may be approximate. A $275.45 basket carries a $22.04 fee and comes to $297.49 before freight. When freight needs a quote, the app still shows this subtotal.

Migration `20261226091301_amount_only_mobile_fee.sql` adds `quote_mobile_service_fee` for guest and signed-in previews. New and replayed v2 receipts omit the internal percentage. Customer-facing quotes and checkout show only money amounts. A missing quote leaves the basket available for a manual quote and prevents checkout until a fee is obtained.

The updated app sends the reviewed goods, fee and amount due in cents to `submit_mobile_order_v2`. The server checks authentication and active account status, calculates amounts independently from the line snapshots and server exchange rate, and rejects goods under $150 or a mismatch with the reviewed amounts. The fee excludes freight. Supplier availability, final prices and payment still require confirmation.

Migration `20261226082044_tiered_mobile_checkout.sql` adds the v2 function and a private receipt table. The original endpoint remains available for older installed apps and queued legacy orders at their original rate. A signed build containing the v2 client is required to change the behavior of installed apps. Existing orders retain the amounts they recorded.

### Retry and regression checks

A retry uses the original reference and account. The server locks by reference, returns the saved receipt on an exact replay and rejects conflicting submissions. The app keeps uncertain submissions queued for reconciliation and returns rejected pricing to the customer for review.

Run `npm run verify:basket-pricing` in `apps/mobile` to test the thresholds, FX rounding and the 38-piece example. Run `apps/web/supabase/tests/mobile_order_v2.sql` only in a disposable PostgreSQL database to exercise checkout and retry behavior.
