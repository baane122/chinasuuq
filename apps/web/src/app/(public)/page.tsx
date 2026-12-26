"use client";

import { useEffect, useState } from "react";
import Image from "next/image";
import Link from "next/link";
import { ArrowUpRight } from "lucide-react";
import { useI18n } from "@/lib/i18n";
import { supabase } from "@/lib/supabase";
import { defaultLanding, landingSchema, LANDING_KEY } from "@/lib/landingContent";
import Hero from "@/components/landing/Hero";
import Marketplaces from "@/components/landing/Marketplaces";
import Journey from "@/components/landing/Journey";
import Shipping from "@/components/landing/Shipping";
import AppDownload from "@/components/landing/AppDownload";
import Help from "@/components/landing/Help";

export default function LandingPage() {
  const [campaign, setCampaign] = useState(defaultLanding);
  const [freight, setFreight] = useState<"air" | "sea">("air");
  const [preview, setPreview] = useState(false);
  const { locale, setLocale } = useI18n();
  const so = locale === "so";
  const copy = campaign[locale];

  useEffect(() => {
    const query = new URLSearchParams(location.search);
    const controller = new AbortController();
    async function load() {
      if (query.get("studio") === "preview") {
        try {
          const draft = landingSchema.safeParse(JSON.parse(sessionStorage.getItem("cs-landing-preview") ?? "null"));
          if (draft.success) {
            setPreview(true);
            setCampaign(draft.data);
            const language = query.get("lang");
            if (language === "so" || language === "en") setLocale(language);
            return;
          }
        } catch { /* Invalid or missing drafts never replace published content. */ }
      }
      const { data, error } = await supabase.from("landing_page").select("value")
        .eq("key", LANDING_KEY).abortSignal(controller.signal).maybeSingle();
      const published = landingSchema.safeParse(data?.value);
      if (!error && published.success && !controller.signal.aborted) setCampaign(published.data);
    }
    void load().catch(() => { /* The static export remains usable offline. */ });
    return () => controller.abort();
  }, [setLocale]);

  return (
    <div className="unified-market" data-motion={campaign.motion ? "on" : "off"}>
      {preview && <div className="market-draft">{so ? "Qabyo" : "Draft preview"} · <a href="/admin/landing/">{so ? "Tafatir" : "Back to editor"}</a></div>}
      <Hero campaign={campaign} onShipping={setFreight} />
      <Marketplaces featured={campaign.featuredMarket} />
      <Journey motion={campaign.motion} />
      <Shipping method={freight} onMethodChange={setFreight} />
      {campaign.showBusiness && <section className="sf-wrap market-business sf-reveal">
        <Image src="/images/market/shop.webp" width={1536} height={1024} alt={so ? "Ganacsade Hargeysa ku hubinaya rarkiisa" : "A Hargeisa shop owner unpacking a shipment"} />
        <div>
          <span className="market-kicker">{so ? "Ganacsatada" : "ChinaSuuq for business"}</span>
          <h2 className="sf-title">{copy.businessTitle}</h2>
          <p className="sf-body">{copy.businessBody}</p>
          <Link href="/business/" className="sf-text-link">{so ? "Dalbo jumlo" : "Get a wholesale quote"} <ArrowUpRight /></Link>
        </div>
      </section>}
      {campaign.showHelp && <Help />}
      <AppDownload />
    </div>
  );
}
