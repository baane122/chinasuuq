"use client";

import Image from "next/image";
import Link from "next/link";
import { ArrowRight, Headset, PackageSearch, Plane, ShieldCheck, Ship, Wallet } from "lucide-react";
import { useI18n } from "@/lib/i18n";

const flightPath = "M48 280C-23 182 88 86 154 128S102 214 125 130C154 14 367 76 424 130S529 183 570 128";

function RouteLabel({ so }: { so: boolean }) {
  return (
    <div className="sf-route">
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

export default function Hero() {
  const { locale, t } = useI18n();
  const so = locale === "so";
  return (
    <section className="sf-hero" id="home">
      <div className="sf-wrap sf-hero-inner">
        <div className="sf-intro">
          <RouteLabel so={so} />
          <h1>
            {so ? "Ka iibso Shiinaha." : "Shop China."}{" "}
            <span>{so ? "Ku hel Soomaaliya." : "Ship to Somalia."}
              <svg viewBox="0 0 300 24" preserveAspectRatio="none" aria-hidden="true">
                <path d="M1 20Q108 -6 278 6Q312 10 293 14Q136 6 11 23Z" fill="currentColor" />
              </svg>
            </span>
          </h1>
          <p>{so
            ? "Ka dooro alaabta aad rabto suuqyada waaweyn ee Shiinaha. Annagaa kuu iibinayna, hubinayna oo kuu keenayna."
            : "Choose from China’s biggest marketplaces. We buy your items, check the quality and deliver to your door."}</p>
          <div className="sf-actions">
            <Link href="/quote" className="sf-btn sf-orange">
              {so ? "Codso qiime" : "Get a free quote"} <ArrowRight />
            </Link>
            <Link href="/track" className="sf-btn sf-outline">
              <PackageSearch />{so ? "Raac dalabka" : "Track order"}
            </Link>
          </div>
          <ul className="sf-perks">
            <li><Wallet />{so ? "Bixi gudaha" : "Local payments"}</li>
            <li><ShieldCheck />{so ? "Tayo hubin" : "Quality checks"}</li>
            <li><Headset />{so ? "Af Soomaali" : "Somali support"}</li>
          </ul>
        </div>
        <div className="sf-scene">
          <div className="sf-sun" />
          <svg className="sf-orbit" viewBox="0 0 640 600" fill="none" aria-hidden="true">
            <mask id="sf-trail">
              <path d={flightPath} className="sf-trace" pathLength="1" stroke="white" strokeWidth="6" strokeDasharray="1" />
            </mask>
            <path d={flightPath} mask="url(#sf-trail)"
              stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeDasharray="6 9" />
            <path d={flightPath} className="sf-beacon" pathLength="1" stroke="currentColor"
              strokeWidth="9" strokeLinecap="round" strokeDasharray=".001 1" />
            <circle cx="48" cy="280" r="9" fill="currentColor" stroke="white" strokeWidth="4"/>
          </svg>
          <Image className="sf-plane" src="/images/storefront/plane.webp" alt="" width={680} height={453} loading="eager" />
          <Image className="sf-shopper" src="/images/storefront/shopper.webp" alt=""
            width={1200} height={1200} fetchPriority="high" loading="eager" />
          {(["air","sea"] as const).map(mode => (
            <a href="#shipping" key={mode} className={`sf-freight sf-${mode}`}>
              <span>{mode === "air" ? <Plane /> : <Ship />}</span>
              <div>{t(`shipping.${mode}`)}<strong>{t(`shipping.${mode}Time`)}</strong></div>
            </a>
          ))}
        </div>
      </div>
    </section>
  );
}
