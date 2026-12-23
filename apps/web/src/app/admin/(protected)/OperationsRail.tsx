import Link from "next/link";
import { ArrowUpRight } from "lucide-react";

const workflows = {
  orders: { description: "Review the order, then check the original payment and delivery evidence.", links: [["Work queue", "/admin/queue/"], ["Payments", "/admin/payments/"], ["Revenue & profit", "/admin/revenue/"], ["Shipments", "/admin/shipments/"]] },
  customers: { description: "Manage customer profiles and review purchase activity without changing order history.", links: [["Orders", "/admin/orders/"], ["Quotes", "/admin/quotes/"]] },
  products: { description: "Maintain catalogue drafts and choose what appears in the mobile storefront.", links: [["Trending picks", "/admin/trending/"], ["Mobile storefront", "/admin/mobile/"], ["Unified search", "/admin/market-search/"]] },
  quotes: { description: "Draft, review and send quotes. Sent prices stay locked.", links: [["Sourcing", "/admin/sourcing/"], ["Orders", "/admin/orders/"], ["Currency", "/admin/settings/?tab=currency"]] },
  sourcing: { description: "Review customer requests and supplier evidence before advancing a purchase.", links: [["Quotes", "/admin/quotes/"], ["Marketplace search", "/admin/market-search/"], ["Orders", "/admin/orders/"]] },
  payments: { description: "Recording payment is not confirmation. Verify the receipt before reconciling.", links: [["Work queue", "/admin/queue/"], ["Orders", "/admin/orders/"], ["Revenue & profit", "/admin/revenue/"], ["Checkout settings", "/admin/settings/?tab=shipping"]] },
  queue: { description: "Prioritize work requiring a staff decision. Dismissal only hides an item for you.", links: [["Orders", "/admin/orders/"], ["Payments", "/admin/payments/"], ["Sourcing", "/admin/sourcing/"]] },
  dashboard: { description: "Open the operational desk, or manage the content and integrations behind the mobile app.", links: [["Revenue & profit", "/admin/revenue/"], ["Mobile home", "/admin/mobile/"], ["Web landing page", "/admin/landing/"], ["API and platform health", "/admin/settings/?tab=system%20health"]] },
} as const;

export function OperationsRail({ desk }: { desk: keyof typeof workflows }) {
  const flow = workflows[desk];
  return (
    <section className="admin-card flex min-w-0 flex-col gap-3 p-4 sm:flex-row sm:items-center sm:justify-between" aria-label="Related workflows">
      <div className="min-w-0">
        <p className="admin-eyebrow mb-1">Workflow guide</p>
        <p className="text-sm leading-relaxed text-[var(--admin-text-muted)]">{flow.description}</p>
      </div>
      <nav className="flex flex-wrap items-center gap-2" aria-label="Open related desk">
        {flow.links.map(([label, href]) => <Link key={href} href={href} className="admin-btn-outline min-h-11 shrink-0 text-xs">{label}<ArrowUpRight size={14} aria-hidden /></Link>)}
      </nav>
    </section>
  );
}
