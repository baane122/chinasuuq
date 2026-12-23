"use client";

import { useEffect, useRef, useState } from "react";
import { ArrowRight, ChevronLeft, ChevronRight, Check, ScanLine, MapPin } from "lucide-react";
import Image from "next/image";
import Link from "next/link";
import { useI18n } from "@/lib/i18n";

const steps = [
  {
    en: ["Choose what you need", "Tell us what you’re looking for, how many you need and where to send it. We’ll check with suppliers and send you a quote in US dollars."],
    so: ["Dooro waxa aad rabto", "Noo sheeg waxaad rabto, tirada iyo meesha aan kuu geynayno. Markaan la xiriirno iibiyeyaasha, waxaan kuu soo diraynaa qiimaha doolarka."],
  },
  {
    en: ["Pay locally, then we inspect", "Approve your quote and pay via ZAAD, EVC Plus, Sahal or bank transfer. In Yiwu, we check the quantity, size and condition before packing."],
    so: ["Bixi lacagta, annagaa hubinayna", "Markaad oggolaato qiimaha, ku bixi ZAAD, EVC Plus, Sahal ama bangi. Yiwu ayaan ku hubinaynaa tirada, cabbirka iyo tayada ka hor inta aanan rarin."],
  },
  {
    en: ["Follow your delivery", "We pack your purchases together and send them by air or sea. Enter your order reference to see the latest shipping update."],
    so: ["La soco gaarsiinta", "Alaabtaada ayaan isku xirnaa oo ku soo dirnaa diyaarad ama markab. Geli lambarka dalabka si aad ula socoto halka rarku marayo."],
  },
];

function ParcelScene({ step, so }: { step: number; so: boolean }) {
  return <div className="parcel-scene" data-step={step} aria-hidden="true">
    <svg viewBox="0 0 560 480" fill="none" className="parcel-grid">
      {[110,145,187,229,277,337,398].map(r => <circle key={r} cx="280" cy="240" r={r} stroke="white" opacity=".29"/>)}
      <path d="M2 350Q235 2 573 139" stroke="white" strokeWidth="2" strokeDasharray="6 7" className="airway" />
    </svg>
    <div className="parcel-floor" />
    {["left","right","main"].map(pos => <Image key={pos} className={"parcel parcel-"+pos} src="/images/market/parcel.webp" width={850} height={850} alt="" />)}
    <div className="parcel-laser"><ScanLine /></div>
    <span className="parcel-seal"><Check /></span>
    <Image className="parcel-air" src="/images/storefront/plane.webp" width={680} height={453} alt=""/>
    <span className="parcel-pin"><MapPin />{so ? "Hargeysa" : "Hargeisa"}</span>
  </div>;
}

export default function Journey({motion, standalone = false}: {motion: boolean; standalone?: boolean}) {
  const {locale, t} = useI18n();
  const so = locale === "so";
  const Heading = standalone ? "h1" : "h2";
  const [step, setStep] = useState(0);
  const [collapsed, setCollapsed] = useState(false);
  const section = useRef<HTMLElement>(null);
  const lastScrollStep = useRef(0);
  useEffect(() => {
    const stage = section.current;
    if (!stage || !motion) return;
    const desktop = matchMedia("(min-width: 900px) and (min-height: 670px) and (prefers-reduced-motion: no-preference)");
    let frame = 0;
    const measure = () => {
      frame = 0;
      if (!desktop.matches) return;
      const box = stage.getBoundingClientRect();
      const range = box.height - window.innerHeight + 74;
      if (range <= 0) return;
      const position = Math.min(1, Math.max(0, (74 - box.top) / range));
      const next = Math.min(2, Math.floor(position * 3));
      if (next !== lastScrollStep.current) {
        lastScrollStep.current = next;
        setStep(next);
        setCollapsed(false);
      }
    };
    const scroll = () => { if (!frame) frame = requestAnimationFrame(measure); };
    scroll();
    window.addEventListener("scroll", scroll, {passive:true});
    window.addEventListener("resize", scroll);
    return () => {
      cancelAnimationFrame(frame);
      window.removeEventListener("scroll", scroll);
      window.removeEventListener("resize", scroll);
    };
  }, [motion]);
  function select(index: number) {
    setStep((index + 3) % 3);
    setCollapsed(false);
  }

  return <section ref={section} className="market-story" id="how-it-works" aria-labelledby="market-story-title">
    <div className="market-sticky">
      <div className="sf-wrap market-journey">
        <div className="market-demo">
          <ParcelScene step={step} so={so} />
          <div className="market-transport">
            <span aria-hidden="true">0{step+1} / 03</span>
            <button onClick={() => select(step-1)} aria-label={so ? "Tallaabadii hore" : "Previous step"}><ChevronLeft /></button>
            <button onClick={() => select(step+1)} aria-label={so ? "Tallaabada xigta" : "Next step"}><ChevronRight /></button>
          </div>
        </div>
        <div className="market-instructions">
          <span className="market-kicker">{so ? "Sida ay u shaqayso" : "How it works"}</span>
          <Heading id="market-story-title" className="sf-title">{so ? "Laga bilaabo Yiwu ilaa albaabkaaga" : "From Yiwu to your door"}<em>.</em></Heading>
          <div className="sf-steps">
            {steps.map((item,i) => {
              const active = step === i && !collapsed;
              return <div key={i} className={active ? "active" : ""}>
                <h3><button aria-expanded={active} aria-controls={"step-"+i} onClick={() => active ? setCollapsed(true) : select(i)}>
                  <span>0{i+1}</span>{item[locale][0]}<ChevronRight size={20}/>
                </button></h3>
                <div className="sf-answer" id={"step-"+i} aria-hidden={!active}><div><p>{item[locale][1]}</p></div></div>
              </div>;
            })}
          </div>
          <Link href={step === 2 ? "/track/" : "/quote/"} className="sf-text-link">
            {step === 2 ? t("nav.trackOrder") : t("nav.getQuote")} <ArrowRight />
          </Link>
        </div>
      </div>
    </div>
  </section>;
}
