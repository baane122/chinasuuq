"use client";

import Image from "next/image";
import Link from "next/link";
import { SOMALIA_PICKS } from "@/lib/somaliaPicks";
import { useSearchParams } from "next/navigation";
import { Suspense } from "react";
import { ArrowUpRight, Loader2 } from "lucide-react";
import QuoteForm from "@/components/quote/QuoteForm";
import { useI18n } from "@/lib/i18n";
import { waLink } from "@/lib/whatsapp";

function RequestForm() {
  const params = useSearchParams();
  const url = params.get("url") ?? "";
  const mp = params.get("mp") ?? undefined;
  const id = params.get("product");
  const product = SOMALIA_PICKS.find(item => item.id === id);
  const qty = params.get("qty") ?? "";
  // Mobile clients also include a fallback description in the legacy url
  // field. Prefer the local translation when the catalog ID is recognized.
  return <QuoteForm key={JSON.stringify([id, qty, url, mp])} product={product}
    defaultUrl={product ? "" : url} defaultMarketplace={mp}
    defaultQuantity={/^\d{1,10}$/.test(qty) && Number(qty) > 0 && Number(qty) <= 2147483647 ? String(Number(qty)) : "1"} />;
}

export default function QuotePage() {
  const { t, locale } = useI18n();
  return (
    <section className="sf-request">
      <div className="sf-wrap sf-section sf-columns sf-enter">
        <div>
          <h1 className="sf-title">{locale === "so" ? t("quote.title") : "Get a free quote"}<em>.</em></h1>
          <p className="sf-body">{t("quote.subtitle")}</p>
          <a href={waLink()} className="sf-text-link" target="_blank" rel="noopener noreferrer">
            {locale === "so" ? "Nagala hadal WhatsApp" : "Chat on WhatsApp"} <ArrowUpRight />
          </a>
          <Link className="sf-quote-browse" href="/#products">
            {locale === "so" ? "Fiiri alaabta la xulay" : "Browse top picks"}
          </Link>
          <Image className="mt-9 hidden rounded-3xl md:block" width={1000} height={667}
            src="/images/storefront/boutique.webp" alt="" />
        </div>
        <Suspense fallback={<Loader2 className="mx-auto size-8 animate-spin text-brand-600" />}>
          <RequestForm />
        </Suspense>
      </div>
    </section>
  );
}
