"use client";

import Image from "next/image";
import Link from "next/link";
import { ArrowRight, PackageSearch, Plane, Ship } from "lucide-react";
import { useI18n } from "@/lib/i18n";
import AppTour from "./AppTour";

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
      Yiwu
      <span><Plane aria-hidden="true" /></span>
      <svg viewBox="0 0 28 28" aria-hidden="true">
        <circle cx="14" cy="14" r="14" fill="#428cd8" />
        <path fill="white" d="M14 6l1.8 5.5h5.7l-4.6 3.4 1.7 5.5-4.6-3.3-4.6 3.3 1.7-5.5-4.6-3.4h5.7z" />
      </svg>
      {so ? "Hargeysa" : "Hargeisa"}
    </div>
  );
}

export default function Hero() {
  const { locale, t } = useI18n();
  const so = locale === "so";
  return (
    <section id="home" className="cs-hero" aria-labelledby="cs-headline">
      <div className="sf-wrap cs-stage">
        <div className="cs-copy">
          <RouteLabel so={so} />
          <h1 id="cs-headline">
            {so ? "Ka iibso Shiinaha." : "Shop China."}{" "}
            <span>{so ? "Ku hel Soomaaliya." : "Ship to Somalia."}</span>
          </h1>
          <p>{so
            ? "Noo sheeg alaabta aad rabto. Qiime doolar ah ayaan kuu soo diraynaa, alaabtana waan kuu hubinaynaa ka hor inta aan la soo rarin."
            : "Tell us what you need. We’ll send a quote in US dollars, buy from the supplier and check your items before shipping."}</p>
          <div className="sf-actions">
            <Link href="/quote" className="sf-btn cs-quote">
              {so ? "Codso qiime" : "Get a free quote"} <ArrowRight aria-hidden="true" />
            </Link>
            <Link href="/track" className="sf-btn cs-track">
              <PackageSearch aria-hidden="true" /> {so ? "Raac dalabka" : "Track order"}
            </Link>
          </div>
          <div className="cs-times">
            {(["air", "sea"] as const).map(mode => (
              <a href="#shipping" key={mode}>
                {mode === "air" ? <Plane aria-hidden="true" /> : <Ship aria-hidden="true" />}
                <span>{t(`shipping.${mode}`)} <strong>{t(`shipping.${mode}Time`)}</strong></span>
              </a>
            ))}
          </div>
        </div>
        <div className="cs-visual">
          <svg className="cs-ribbon" viewBox="0 0 700 620" fill="none" aria-hidden="true">
            <defs>
              <linearGradient id="cs-light" x1="0%" y1="0%" x2="100%" y2="35%">
                <stop stopColor="#fff8c2" stopOpacity="0" />
                <stop offset=".45" stopColor="#ffedb7" stopOpacity=".55" />
                <stop offset="1" stopColor="#ffe19c" stopOpacity=".06" />
              </linearGradient>
            </defs>
            <path d="M-65 546C108 163 813 -55 803 195C796 365 289 641 -46 752C306 574 788 327 780 182C769 15 125 278 -65 546Z" fill="url(#cs-light)" />
            <path d="M-68 503C123 170 829 -90 835 162C840 311 400 607 -90 757" stroke="#fff4cf" strokeOpacity=".65" strokeWidth="1.6" />
            <path className="cs-trail" pathLength="1" d="M-68 503C123 170 829 -90 835 162C840 311 400 607 -90 757" stroke="white" strokeLinecap="round" strokeWidth="4" strokeDasharray=".09 1" />
            {[[161,182,7],[576,394,10],[150,108,13],[614,179,5],[77,279,5]].map(([x,y,r]) =>
              <path key={x} transform={`translate(${x} ${y}) scale(${r})`} d="M0-1Q.09-.1 1 0Q.09.1 0 1Q-.09.1-1 0Q-.09-.1 0-1" fill="white" />)}
          </svg>
          <Image className="cs-jet" src="/images/storefront/plane.webp" alt="" width={680} height={453} loading="eager" />
          <Image className="cs-portrait" src="/images/unified/shopper.webp" alt=""
            width={1120} height={1120} fetchPriority="high" loading="eager" />
          <AppTour />
        </div>
      </div>
    </section>
  );
}
