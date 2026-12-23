"use client";

import Image from "next/image";
import { ArrowRight, Check, Download, MessageCircle, Plane, ScanLine, PackageCheck, Pause, Play } from "lucide-react";
import { useI18n } from "@/lib/i18n";
import AppTour from "./AppTour";
import { heroSources, defaultLanding, type LandingContent } from "@/lib/landingContent";
import { androidDownload } from "@/lib/androidDownload";
import { useSupportLink } from "@/lib/whatsappPublished";
import { useState } from "react";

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

export default function Hero({ campaign = defaultLanding }: { campaign?: LandingContent }) {
  const { locale, t } = useI18n();
  const supportLink = useSupportLink();
  const so = locale === "so";
  const [paused, setPaused] = useState(false);
  const copy = campaign[locale];
  const download = campaign.action === "download";
  const chat = campaign.action === "whatsapp";
  const long = Math.max(copy.headline.length, copy.accent.length) > 15;
  return (
    <section id="home" className="market-hero" aria-labelledby="cs-headline" data-paused={paused}>
      <div className="sf-wrap market-stage">
        <div className="market-copy">
          <RouteLabel so={so} />
          <h1 id="cs-headline" className={long ? "market-long" : ""}>
            <span>{copy.headline}</span>{" "}
            <span>{copy.accent}</span>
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
              <a href="#shipping" key={mode}>
                {mode === "air" ? <Plane /> : <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeLinecap="round" strokeWidth="1.7" strokeLinejoin="round" aria-hidden="true"><path d="M5 18l-3-6 10-3 10 3-3 6M5 11V5h14v6M10 5V2h4v3M12 9v8M2 21q2-2 5 0 2-2 5 0 2-2 5 0 2-2 5 0"/></svg>}
                <span>{t("shipping."+mode)} <strong>{t("shipping."+mode+"Time")}</strong></span>
              </a>
            ))}
          </div>
        </div>
        <div className="market-art">
          <div className="market-sun" aria-hidden="true" />
          <svg viewBox="0 0 660 620" className="market-orbit" fill="none" aria-hidden="true">
            <path d="M82 544C-129 500 86 166 403 110C782 43 671 334 504 456" stroke="#f79550" strokeWidth="2.2" strokeDasharray="6 9" strokeLinecap="round" />
            <path d="M64 545C-139 459 134 111 485 108" pathLength="1" stroke="#fe6513" strokeWidth="4" strokeDasharray=".05 1" strokeLinecap="round" className="market-light"/>
            <path d="M15 453C-65 308 388 21 581 112" stroke="#ffc7a0" strokeWidth="1.3" />
            {[[91,241,13],[578,350,16],[456,76,7],[119,224,5],[560,383,6]].map(([x,y,r]) =>
              <path key={x} transform={`translate(${x} ${y}) scale(${r})`} fill={x>500 ? "white" : "#ff751f"}
                d="M0-1Q.09-.1 1 0Q.09.1 0 1Q-.09.1-1 0Q-.09-.1 0-1" />)}
          </svg>
          <Image className="market-portrait" data-portrait={campaign.hero} src={heroSources[campaign.hero]}
            alt="" width={1122} height={1402} loading="eager" fetchPriority="high" />
          <Image className="market-jet" src="/images/storefront/plane.webp" alt="" width={680} height={453} loading="eager" />
          <div className="market-scan" aria-hidden="true"><ScanLine /></div>
          <a className="market-arrival" href="/track/" aria-label={so ? "La soco rarkaaga" : "Track your shipment"}>
            <span><PackageCheck /></span>
            <span><small>{so ? "La soco rarka" : "Shipment tracking"}</small><b>Yiwu <ArrowRight /> {so ? "Hargeysa" : "Hargeisa"}</b>
              <i><em /></i>
            </span>
            <Check />
          </a>
          {campaign.motion && <button className="market-pause" aria-pressed={paused}
            aria-label={paused ? (so ? "Sii wad dhaqdhaqaaqa" : "Play animation") : (so ? "Jooji dhaqdhaqaaqa" : "Pause animation")}
            onClick={() => setPaused(!paused)}>{paused ? <Play /> : <Pause />}</button>}
        </div>
      </div>
    </section>
  );
}
