"use client";

import { useState } from "react";
import { HomeProducts } from "./TopPicks";
import Image from "next/image";
import Link from "next/link";
import { ArrowLeft, ArrowRight, Minus, Plus } from "lucide-react";
import { useI18n } from "@/lib/i18n";

const steps = [
  {
    image: "boutique",
    en: ["Choose your products", "Browse in the app or describe what you need. Our team will send prices in US dollars on WhatsApp, including an estimate for shipping."],
    so: ["Dooro alaabta", "Abka ka raadi alaab ama noo sheeg waxa aad rabto. WhatsApp ayaan kuugu soo diraynaa qiimaha doolarka iyo qiyaasta kharashka rarka."],
  },
  {
    image: "inspection",
    en: ["Pay locally, then we inspect", "Approve your quote and pay with ZAAD, EVC Plus, Sahal or a bank transfer. We buy the goods and check the quantity, size, color and condition in China."],
    so: ["Bixi lacagta, annagaa hubinayna", "Markaad qiimaha oggolaato, ku bixi ZAAD, EVC Plus, Sahal ama bangi. Waxaan kuu iibinaynaa alaabta, annagoo hubinayna tirada, cabbirka, midabka iyo tayada."],
  },
  {
    image: "freight",
    en: ["Follow your delivery", "We pack your items together for air or sea freight. Use your order number to follow your shipment through customs to pickup or delivery."],
    so: ["La soco gaarsiinta", "Alaabta ayaan isku xirxirnaa oo ku soo dirnaa diyaarad ama markab. Lambarka dalabka kala soco kastamka iyo marka aad alaabta qaadan karto ama laguu keenayo."],
  },
];

export default function HowItWorks({ standalone = false }: { standalone?: boolean }) {
  const { locale, t } = useI18n();
  const [current, setCurrent] = useState(0);
  const [expanded, setExpanded] = useState(true);
  const Heading = standalone ? "h1" : "h2";

  function showStep(index: number) {
    setCurrent((index + steps.length) % steps.length);
    setExpanded(true);
  }

  return (
    <section id="how-it-works" className="sf-wrap sf-section sf-guide">
      <div className="sf-frame sf-reveal">
        {steps.map(({ image }, index) => (
          <Image key={image} className={index === current ? "is-shown" : ""}
            src={`/images/storefront/${image}.webp`} width={1000} height={667} alt=""
            loading={standalone && index === 0 ? "eager" : "lazy"} />
        ))}
        <div className="sf-guide-controls">
          <div className="sf-guide-progress" aria-hidden="true">
            {steps.map(({ image }, index) => (
              <span key={image} className={index === current ? "is-current" : ""} />
            ))}
          </div>
          <span className="sr-only" role="status">{steps[current][locale][0]}</span>
          <button onClick={() => showStep(current - 1)}
            aria-label={locale === "so" ? "Tallaabadii hore" : "Previous step"}>
            <ArrowLeft size={19} />
          </button>
          <button onClick={() => showStep(current + 1)}
            aria-label={locale === "so" ? "Tallaabada xigta" : "Next step"}>
            <ArrowRight size={19} />
          </button>
        </div>
      </div>
      <div className="sf-reveal">
        <Heading className="sf-title">{locale === "so" ? t("nav.howItWorks") : "How it works"}<em>.</em></Heading>
        <div className="sf-steps">
          {steps.map((step, index) => {
            const active = current === index && expanded;
            const [title, explanation] = step[locale];
            return (
              <div key={step.image}>
                <h3>
                  <button aria-expanded={active} aria-controls={`step-${index}`}
                    onClick={() => active ? setExpanded(false) : showStep(index)}>
                    <span>0{index + 1}</span>{title}
                    {active ? <Minus /> : <Plus />}
                  </button>
                </h3>
                <div id={`step-${index}`} aria-hidden={!active} className="sf-answer">
                  <div><p>{explanation}</p></div>
                </div>
              </div>
            );
          })}
        </div>
        {!standalone && current === 0 && expanded && <HomeProducts />}
        <Link href={current === 2 ? "/track" : "/quote"} className="sf-text-link">
          {current === 2 ? t("nav.trackOrder") : t("nav.getQuote")} <ArrowRight />
        </Link>
      </div>
    </section>
  );
}
