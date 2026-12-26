import Link from "next/link";
import { ArrowUpRight, CornerDownRight } from "lucide-react";

const workflows = {
  orders: { description: "Review the order, then check the original payment and delivery evidence.", links: [["Work queue", "/admin/queue/"], ["Payments", "/admin/payments/"], ["Revenue & profit", "/admin/revenue/"], ["Shipments", "/admin/shipments/"]] },
  customers: { description: "Manage customer profiles and review purchase activity without changing order history.", links: [["Orders", "/admin/orders/"], ["Quotes", "/admin/quotes/"]] },
  products: { description: "Maintain catalogue drafts and choose what appears in the mobile storefront.", links: [["Trending picks", "/admin/trending/"], ["Mobile storefront", "/admin/mobile/"], ["Unified search", "/admin/market-search/"]] },
  quotes: { description: "Draft, review and send quotes. Sent prices stay locked.", links: [["Sourcing", "/admin/sourcing/"], ["Orders", "/admin/orders/"], ["Currency", "/admin/settings/?tab=currency"]] },
  sourcing: { description: "Review customer requests and supplier evidence before advancing a purchase.", links: [["Quotes", "/admin/quotes/"], ["Marketplace search", "/admin/market-search/"], ["Orders", "/admin/orders/"]] },
  payments: { description: "Recording payment is not confirmation. Verify the receipt before reconciling.", links: [["Work queue", "/admin/queue/"], ["Orders", "/admin/orders/"], ["Revenue & profit", "/admin/revenue/"], ["Checkout settings", "/admin/settings/?tab=shipping"]] },
  queue: { description: "Prioritize work requiring a staff decision. Dismissal only hides an item for you.", links: [["Orders", "/admin/orders/"], ["Payments", "/admin/payments/"], ["Sourcing", "/admin/sourcing/"]] },
  dashboard: { description: "More tools", links: [["Revenue & profit", "/admin/revenue/"], ["Mobile home", "/admin/mobile/"], ["Web landing page", "/admin/landing/"], ["API and platform health", "/admin/settings/?tab=system%20health"]] },
} as const;

export function OperationsRail({ desk }: { desk: keyof typeof workflows }) {
  const flow = workflows[desk];
  return (
    <section className="desk-related" aria-label="Related workflows">
      <p><CornerDownRight size={15} aria-hidden />{flow.description}</p>
      <nav aria-label="Open related desk">
        {flow.links.map(([label, href]) => (
          <Link key={href} href={href}>{label}<ArrowUpRight size={13} aria-hidden /></Link>
        ))}
      </nav>
    </section>
  );
}
