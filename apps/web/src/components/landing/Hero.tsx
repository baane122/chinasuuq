"use client";

import Image from "next/image";
import { ArrowRight, ArrowUpRight, Download, MessageCircle, Plane, Ship, Pause, Play } from "lucide-react";
import { useI18n } from "@/lib/i18n";
import AppTour from "./AppTour";
import { heroSources, defaultLanding, type LandingContent } from "@/lib/landingContent";
import { androidDownload } from "@/lib/androidDownload";
import { useSupportLink } from "@/lib/whatsappPublished";
import { useEffect, useRef, useState } from "react";

function RouteLabel({ so }: { so: boolean }) {
  return (
    <div className="cs-route">
      <svg viewBox="0 0 28 28" aria-hidden="true">
        <circle cx="14" cy="14" r="14" fill="#e92319" />
        <g fill="#ffde30">
          <path d="M10 6.8l1.3 3.8h4l-3.2 2.3 1.2 3.8-3.3-2.3-3.2 2.3 1.2-3.8-3.2-2.3h4z" />
          {[ [16,5], [19.5,8.5], [19.5,13], [16,16.6] ].map(([x,y]) =>
            <path key={y} transform={`translate(${x} ${y}) rotate(${y * 10})`}
              d="M0-1.8l.44 1.3h1.4L.7.3 1.1 1.6 0 .8-1.1 1.6-.7.3-1.84-.5h1.4z" />)}
        </g>
      </svg>
      {so ? "Shiinaha" : "China"}
      <span><Plane aria-hidden="true" /></span>
      <svg viewBox="0 0 28 28" aria-hidden="true">
        <circle cx="14" cy="14" r="14" fill="#428cd8" />
        <path fill="white" d="M14 6l1.8 5.5h5.7l-4.6 3.4 1.7 5.5-4.6-3.3-4.6 3.3 1.7-5.5-4.6-3.4h5.7z" />
      </svg>
      {so ? "Soomaaliya" : "Somalia"}
    </div>
  );
}

function Flight() {
  return <div className="market-flight" aria-hidden="true">
    <svg viewBox="0 0 310 140" fill="none">
      <path d="M8 126 C86 143 146 51 101 60 C65 67 115 157 222 55" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeDasharray="4 7" />
      <circle cx="8" cy="126" r="6" fill="white" stroke="currentColor" strokeWidth="2" />
      <circle cx="8" cy="126" r="2.5" fill="currentColor" />
    </svg>
    <Image className="market-jet" src="/images/storefront/plane.webp" alt="" width={680} height={453} loading="eager" />
  </div>;
}

export default function Hero({ campaign = defaultLanding, onShipping }: {
  campaign?: LandingContent;
  onShipping?: (method: "air" | "sea") => void;
}) {
  const { locale, t } = useI18n();
  const supportLink = useSupportLink();
  const so = locale === "so";
  const [paused, setPaused] = useState(false);
  const hero = useRef<HTMLElement>(null);
  useEffect(() => {
    const node = hero.current;
    if (!node || !("IntersectionObserver" in window)) return;
    const observer = new IntersectionObserver(([entry]) => {
      node.toggleAttribute("data-away", !entry.isIntersecting);
    });
    observer.observe(node);
    return () => observer.disconnect();
  }, []);
  const copy = campaign[locale];
  const download = campaign.action === "download";
  const chat = campaign.action === "whatsapp";
  const long = Math.max(copy.headline.length, copy.accent.length) > 15;
  return (
    <section ref={hero} data-hero={campaign.hero} id="home" className="market-hero" aria-labelledby="cs-headline" data-paused={paused}>
      <div className="sf-wrap market-stage">
        <div className="market-copy">
          <RouteLabel so={so} />
          <h1 id="cs-headline" className={long ? "market-long" : ""}>
            <span>{copy.headline}</span>{" "}
            <span>{copy.accent}
              {!long && <svg className="market-stroke" viewBox="0 0 320 25" preserveAspectRatio="none" aria-hidden="true">
                <path d="M3 18C70 1 227 -6 314 11Q322 15 314 17C221 5 104 11 6 24Q-2 24 3 18Z" fill="currentColor"/>
              </svg>}
            </span>
          </h1>
          <p>{copy.body}</p>
          <div className="market-actions">
            <a href={download ? androidDownload.href : chat ? supportLink : "/quote/"} download={download}
              className="sf-btn market-primary">
              {copy.cta}{download ? <Download /> : chat ? <MessageCircle /> : <ArrowRight />}
            </a>
            <AppTour />
          </div>
          <div className="market-speeds">
            {(["air", "sea"] as const).map(mode => (
              <a href="#shipping" key={mode} onClick={() => onShipping?.(mode)}>
                {mode === "air" ? <Plane /> : <Ship />}
                <span>{t("shipping."+mode)} <strong>{t("shipping."+mode+"Time")}</strong></span>
              </a>
            ))}
          </div>
        </div>
        <div className="market-art">
          <picture>
            {campaign.hero === "shopper" && <source media="(max-width: 700px)" srcSet="/images/market/guangzhou-sm.webp" />}
            <Image className="market-portrait" src={heroSources[campaign.hero]}
              alt="" width={1536} height={1024} loading="eager" fetchPriority="high" />
          </picture>
          <Flight />
          <a className="market-arrival" href="/track/" aria-label={so ? "La soco rarkaaga" : "Track your shipment"}>
            <Image width={62} height={62} alt="" src="/images/market/parcel.webp" />
            <span><small>{so ? "La soco rarka" : "Shipment tracking"}</small>
              <b>Yiwu <ArrowRight /> {so ? "Hargeysa" : "Hargeisa"}</b>
              <i><em /></i>
            </span>
            <ArrowUpRight />
          </a>
          {campaign.motion && <button className="market-pause" aria-pressed={paused}
            aria-label={paused ? (so ? "Sii wad dhaqdhaqaaqa" : "Play animation") : (so ? "Jooji dhaqdhaqaaqa" : "Pause animation")}
            onClick={() => setPaused(!paused)}>{paused ? <Play /> : <Pause />}</button>}
        </div>
      </div>
    </section>
  );
}
