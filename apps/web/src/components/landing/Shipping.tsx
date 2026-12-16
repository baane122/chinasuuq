"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { ArrowRight, Plane, Ship } from "lucide-react";
import { useI18n } from "@/lib/i18n";

export default function Shipping({ standalone = false }: { standalone?: boolean }) {
  const { t, locale } = useI18n();
  const so = locale === "so";
  const router = useRouter();
  const Heading = standalone ? "h1" : "h2";

  return (
    <section id="shipping" className="sf-shipping">
      <div className="sf-wrap sf-section sf-columns sf-reveal" id="shipping-options">
        <div>
          <Heading className="sf-title">{so ? "Dooro habka rarka" : "Shipping options"}<em>.</em></Heading>
          <p className="sf-body">{so
            ? "Muddadan waxaa laga bilaabaa marka rarku Shiinaha ka baxo. Magaalada iyo kastamku way beddeli karaan waqtiga gaarsiinta."
            : "Estimates start when your order leaves China. Delivery times can vary by destination and customs clearance."}</p>
          <Link href="/quote" className="sf-text-link">{so ? "Hel qiimaha rarka" : "Get a shipping quote"} <ArrowRight /></Link>
        </div>
        <dl className="sf-methods">
          {(["air", "sea"] as const).map((mode) => (
            <div key={mode}>
              <dt>
                {mode === "air" ? <Plane /> : <Ship />}
                <span>{t(`shipping.${mode}`)}<small>{t(`shipping.${mode}Best`)}</small></span>
              </dt>
              <dd>{t(`shipping.${mode}Time`)}</dd>
            </div>
          ))}
        </dl>
      </div>
      {standalone && (
        <div id="tracking" className="sf-wrap sf-columns border-t border-dark-100 py-10">
          <h2 className="sf-title">{t("nav.trackOrder")}<em>.</em></h2>
          <form className="sf-search" onSubmit={event => {
            event.preventDefault();
            const ref = new FormData(event.currentTarget).get("ref")?.toString().trim();
            if (ref) router.push(`/track?ref=${encodeURIComponent(ref)}`);
          }}>
            <input name="ref" required pattern=".*\S.*" aria-label={so ? "Lambarka dalabka" : "Order reference"} placeholder="CS-2026-00125" />
            <button className="sf-btn sf-ink">{so ? "Raadi" : "Track"} <ArrowRight /></button>
          </form>
        </div>
      )}
    </section>
  );
}
