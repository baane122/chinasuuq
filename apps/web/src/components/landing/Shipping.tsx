"use client";

import Image from "next/image";
import Link from "next/link";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { ArrowRight, CircleCheck, Plane, Ship } from "lucide-react";
import { useI18n } from "@/lib/i18n";

type Method = "air" | "sea";
type Options = {
  standalone?: boolean;
  method?: Method;
  onMethodChange?: (method: Method) => void;
};

export default function Shipping({ standalone = false, method, onMethodChange }: Options) {
  const { t, locale } = useI18n();
  const so = locale === "so";
  const router = useRouter();
  const Heading = standalone ? "h1" : "h2";
  const [preferred, setPreferred] = useState<Method>("air");
  const selected = method ?? preferred;

  return (
    <section id="shipping" className="sf-shipping">
      <div className="sf-wrap sf-section sf-freight sf-reveal" id="shipping-options">
        <div className="sf-freight-intro">
          <Heading className="sf-title">{so ? "Dooro habka rarka" : "Shipping options"}<em>.</em></Heading>
          <p className="sf-body">{so
            ? "Muddadan waxaa laga bilaabaa marka rarku Shiinaha ka baxo. Magaalada iyo kastamku way beddeli karaan waqtiga gaarsiinta."
            : "Estimates start when your order leaves China. Delivery times can vary by destination and customs clearance."}</p>
        </div>
        <div className="sf-choices" role="group" aria-label={so ? "Habka rarka" : "Shipping method"}>
          {(["air", "sea"] as const).map(mode => (
            <button type="button" key={mode} aria-pressed={selected === mode} aria-controls="freight-photo"
              onClick={() => (onMethodChange ?? setPreferred)(mode)}>
              {mode === "air" ? <Plane /> : <Ship />}
              <span>{t(`shipping.${mode}`)} <b>{t(`shipping.${mode}Time`)}</b><small>{t(`shipping.${mode}Best`)}</small></span>
              <CircleCheck />
            </button>
          ))}
          <Link href="/quote" className="sf-text-link">{so ? "Hel qiimaha rarka" : "Get a shipping quote"} <ArrowRight /></Link>
        </div>
        <div className="sf-freight-photo" id="freight-photo" data-method={selected}>
          <Image src="/images/market/air-cargo.webp" width={1120} height={747} loading={standalone ? "eager" : "lazy"} alt="" />
          <Image src="/images/storefront/freight.webp" width={1120} height={747} alt="" />
          <div role="status" aria-atomic="true">
            <span key={selected}><small>{t(`shipping.${selected}`)}</small>{t(`shipping.${selected}Time`)}</span>
          </div>
        </div>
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
