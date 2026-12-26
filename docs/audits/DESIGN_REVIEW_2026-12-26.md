# ChinaSuuq design review

26 December 2026 · Private review · Based on `e972630`

The redesign covers eight public pages, 24 Mission Control routes and 43 Expo screen files. Counts include compatibility routes and redirects. They are separate from the counts of screens exercised in a browser. Existing logos, the web orange `#FF5A0A` and the mobile orange `#FF690F` remain in place.

## What changed

| Finding | Change | Evidence |
| --- | --- | --- |
| The home page repeated a decorative parcel across all three steps. | A new Guangzhou campaign introduces the service. The guide now demonstrates a search, a warehouse check and delivery. A shopper can swipe, use the arrows or choose a step. | Verified scroll, keyboard controls, motion pause and reduced motion. The phone hero is a 38,174-byte WebP. |
| Air and sea shortcuts landed on the same general explanation. | Each selects the corresponding photo and time estimate. Both estimates remain visible when comparing methods. | Verified switching to sea, changing to Somali and choosing air with the keyboard. |
| Mobile search had separate entry modes and duplicate controls above results. | The main field recognizes words or product links. Camera and gallery remain optional. Market and category selections work together. | Local search, sorting, drafts, account changes, product links, photo consent UI, errors and cancellation checked with isolated data. |
| A hidden tab could redirect the All markets link to Home. | The tab remains reachable by link, outside the five visible navigation items. A route check guards against links to disabled tabs. | Browser navigation and static route checks passed. |
| Empty home rails did not lead shoppers to an action. | The mobile app can show labeled sourcing ideas and quote actions when catalogue data is missing. Loaded catalogue products retain their own price and inventory state. | Checked both languages with empty and sample catalogues. No external inventory was activated. |
| Buttons differed across checkout, accounts and order screens. | Shared glass highlights, pressed states, larger targets and reduced-motion handling now carry through the shopping and account flows. | Inspected narrow and wide browser layouts. The glass effect uses gradients and borders, with no new native dependency. |
| The dashboard required a scroll to reach the main charts. | Open work, totals and performance are visible earlier. Responsive tables, navigation and forms share new surfaces, type and focus states. | Inspected 24 staff routes at 320, 390, 820 and 1440 pixels with synthetic staff data. Tested chart and table controls, filters, saved views, permissions and login. |
| The mobile close control briefly broke desktop command search during the redesign. | Initial focus now goes to the visible search field. | Targeted keyboard regression passed, followed by a clean full browser run. |

## Page coverage

### Public website

| Pages | Review |
| --- | --- |
| Home | English and Somali campaigns, marketplace quote links, app tour, phone image selection, flight animation and tracking shortcut. No product grid. |
| How it works, Shipping | Shared three-scene guide, freight selector and standalone tracking form. |
| About, Business | Story layout, images, action hierarchy, wholesale request dialog, keyboard return. |
| Quote, Track | Product and marketplace prefill, translated form state, failure and retry, tracking reference and timeline, unavailable service versus unknown reference. |
| Help | Accordion, support links and freight options. |
| Error and missing-page states | Separate bilingual recovery controls outside the eight-page count. |

### Mission Control

| Routes under /admin | Review |
| --- | --- |
| Overview, Login, Queue | Dashboard hierarchy, work queue, command search, mobile drawer, sign-in, reduced motion and dark mode. |
| Orders, Customers, Payments, Revenue, Quotes | Lists, detail drawers, totals, filters, density, protected actions and responsive data presentation. |
| Sourcing, Warehouse, Shipments | Work status, package measurements, shipment assignment and order review. |
| Products, Trending, Mobile, Landing | Product and banner editors, bilingual drafts, scheduling and site previews. |
| Market search, Marketplaces, Rates, Settings | Source status, legacy routing, configuration and permissions. Marketplaces redirects to Market search. Rates shares the Settings navigation state. |
| Activity, AI, Notifications, Staff, WhatsApp | History, tools, role-aware actions, notification drafts and bilingual template controls. |

### Expo mobile

| Screen group | Coverage |
| --- | --- |
| Entry and accounts | Index, onboarding, sign-in, sign-up, forgot password, verify email, set password and missing page. |
| Shopping | Home, categories, markets, basket, orders, account, search, compatibility marketplace entry, product, cart and checkout. |
| Fulfilment | Order detail, success and tracking, notification list and preferences. |
| Profile and help | About, add address, addresses, help, order history, payment methods, personal information, privacy, referral, returns, security, shipping information, terms, wishlist, settings and support. |
| Staff | Welcome, marketplaces and staff supplier browser. Access rules and historical marketplace references are retained. |

The navigation check covers 43 screen files, 44 route registrations and 174 link targets. Browser inspection included 31 guest URLs at 320 pixels, with selected flows at 360, 390, 393, 768 and 1,024 pixels and short landscape layouts. The route review includes protected and redirect-only screens. It does not establish physical-device coverage for every screen.

## Validation and release notes

- The production web export completed. All 208 unit tests and 91 offline Playwright tests passed. The route audit followed 72 distinct local links across 32 pages. Web lint reported one pre-existing unused-variable warning in `scripts/verify-ai-credentials.mjs` and zero errors.
- Web schema and contract verification, joins, tracking errors, AI client tests, all 21 admin guardrails, cross-client market IDs and staff-role vocabulary passed. The billing and authorization rules were left in place.
- Mobile TypeScript, the Expo route graph, the mobile verification suite and local Android and iOS JavaScript bundle exports passed. Browser reviews used React Native Web. Native camera permissions, keyboard and safe-area behavior on physical devices, signed installation, real checkout and live staff writes remain unverified.
- The old signed Android 1.0.0 build 6 still matches its published binary checksum. The APK freshness gate rejects it for this changed source. A new signed build and a matching manifest are needed before offering the new app for download. No binary was relabeled. No iOS release or store submission was made.
- Marketplace access depends on provider configuration. Offline preview data represents examples. The redesign does not connect a new live supplier feed. Production data, endpoint settings and permissions were left unchanged.
- **Delivery estimate to confirm.** Web translations show 25–40 days for sea freight. The app estimator and current app handbook show 25–35 days. Both were preserved pending a business decision. Air freight reads 7–14 days in both.
- This is a private change set. No release was pushed to GitHub, Vercel, Expo or an app store.
