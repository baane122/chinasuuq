"use client";

import Image from "next/image";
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
  return <QuoteForm key={JSON.stringify([url, mp])} defaultUrl={url} defaultMarketplace={mp} />;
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
