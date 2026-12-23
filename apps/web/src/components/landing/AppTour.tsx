"use client";

import { useRef, useState } from "react";
import Image from "next/image";
import { ArrowLeft, ArrowRight, Maximize2, X } from "lucide-react";
import { useI18n } from "@/lib/i18n";

const screens = [
  {
    image: "home",
    en: ["Explore the shop", "Browse categories or choose a marketplace to start your search."],
    so: ["Dukaanka ka dhex raadi", "Fiiri qaybaha alaabta ama dooro suuqa aad rabto inaad wax ka raadiso."],
  },
  {
    image: "camera",
    en: ["Search by photo", "Frame the item you want, then look for similar products."],
    so: ["Sawir ku raadi", "Sawirka ka dhex dooro shayga aad rabto si aad u hesho alaab u eg."],
  },
  {
    image: "basket",
    en: ["Review your basket", "Check quantities and service fees before you confirm an order."],
    so: ["Hubi dambiishaada", "Hubi tirada alaabta iyo khidmadda adeegga ka hor intaadan xaqiijin dalabka."],
  },
  {
    image: "tracking",
    en: ["Follow a shipment", "See where a shipment is on its way from Yiwu to Hargeisa."],
    so: ["La soco rarka", "Eeg halka uu marayo rarkaaga ka imanaya Yiwu ee ku socda Hargeysa."],
  },
];

export default function AppTour() {
  const { locale } = useI18n();
  const so = locale === "so";
  const dialog = useRef<HTMLDialogElement>(null);
  const touch = useRef<number | null>(null);
  const [index, setIndex] = useState(0);
  const step = screens[index];
  const [heading, body] = step[locale];
  function move(direction: number) {
    setIndex(i => (i + direction + screens.length) % screens.length);
  }

  return (
    <>
      <button type="button" className="cs-preview" aria-haspopup="dialog"
        onClick={() => { setIndex(0); dialog.current?.showModal(); }}>
        <span className="cs-phone">
          <Image src={`/images/unified/home-${locale}.webp`} width={780} height={1640}
            alt="" loading="eager" />
        </span>
        <span className="cs-preview-label"><Maximize2 size={15} aria-hidden="true" />
          {so ? "Daawo abka" : "Preview app"}</span>
      </button>
      <dialog ref={dialog} className="cs-tour" aria-labelledby="cs-tour-title"
        onClick={event => { if (event.target === event.currentTarget) dialog.current?.close(); }}
        onKeyDown={event => {
          if (event.key === "ArrowRight") move(1);
          if (event.key === "ArrowLeft") move(-1);
        }}>
        <div className="cs-tour-content"
          onTouchStart={e => { touch.current = e.touches.length === 1 ? e.touches[0].clientX : null; }}
          onTouchEnd={e => {
            if (touch.current === null) return;
            const dx = e.changedTouches[0].clientX - touch.current;
            touch.current = null;
            if (Math.abs(dx) > 48) move(dx > 0 ? -1 : 1);
          }}>
          <button type="button" className="cs-close" aria-label={so ? "Xir" : "Close preview"} onClick={() => dialog.current?.close()}><X /></button>
          <div className="cs-tour-image">
            <Image key={step.image} src={`/images/unified/${step.image}-${locale}.webp`}
              alt={heading} width={780} height={1640} unoptimized />
          </div>
          <div className="cs-tour-info">
            <div aria-live="polite" aria-atomic="true">
              <small>{so ? "Muuqaal tijaabo ah" : "App preview"} · {index + 1} / {screens.length}</small>
              <h2 id="cs-tour-title">{heading}</h2>
              <p>{body}</p>
            </div>
            <div className="cs-tour-controls">
              <button type="button" onClick={() => move(-1)} aria-label={so ? "Kii hore" : "Previous screen"}><ArrowLeft /></button>
              {screens.map((item, i) => (
                <button key={item.image} type="button" onClick={() => setIndex(i)}
                  aria-label={item[locale][0]} aria-pressed={i === index}><span /></button>
              ))}
              <button type="button" onClick={() => move(1)} aria-label={so ? "Kan xiga" : "Next screen"}><ArrowRight /></button>
            </div>
            <p className="cs-note">{so ? "Kani waa tusaale. Abka hadda la heli karo wuu ka duwanaan karaa." :
              "Sample screens from the next version. The current Android app may look different."}</p>
          </div>
        </div>
      </dialog>
    </>
  );
}
