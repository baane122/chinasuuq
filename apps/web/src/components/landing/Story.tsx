"use client";

import { useRef, useState } from "react";
import dynamic from "next/dynamic";
import Image from "next/image";
import Link from "next/link";
import { ArrowRight, MessageCircle } from "lucide-react";
import { useI18n } from "@/lib/i18n";
import { useSupportLink } from "@/lib/whatsappPublished";
import Shipping from "./Shipping";

const QuoteRequestModal = dynamic(() => import("@/components/quote/QuoteRequestModal"), { ssr: false });

export default function Story({ business = false }: { business?: boolean }) {
  const { locale, t } = useI18n();
  const supportLink = useSupportLink();
  const so = locale === "so";
  const [open, setOpen] = useState(false);
  const trigger = useRef<HTMLButtonElement>(null);
  const copy = business ? {
    title: so ? "Jumlo u soo iibso dukaankaaga" : "Buy wholesale for your shop",
    text: so ? "Noo sheeg waxaad iibiso, miisaaniyaddaada iyo tirada aad rabto. Waxaan kuu raadinnaa alaab-qeybiyeyaal, kuu barbar dhignaa qiimaha halkii xabbo oo kuu xisaabinnaa rarka." :
      "Tell us what you sell, your budget and the quantities you need. We’ll compare suppliers, confirm minimum orders and send a breakdown of unit prices and freight in US dollars.",
    detail: so ? "Alaabta aad ka dalbato iibiyeyaal kala duwan hal mar ayaan hubin karnaa oo isku soo rari karnaa." :
      "Ordering from several suppliers? We can inspect and pack everything together before dispatch.",
    image: "boutique",
  } : {
    title: so ? "Kooxdaada wax iibsiga ee Shiinaha" : "Your shopping team in China",
    text: so ? "ChinaSuuq waxay ku xirtaa suuqyada Shiinaha macaamiisha Muqdisho, Hargeysa iyo magaalooyin kale. Af Soomaali ama Ingiriisi noogu sheeg waxaad rabto." :
      "ChinaSuuq connects shoppers and businesses in Mogadishu, Hargeisa and beyond with suppliers in China. Speak to us in Somali or English and pay locally.",
    detail: so ? "Alaabta waxaan ku hubinnaa bakhaarkayaga Shiinaha. Waxaan kaa caawinaynaa iibsiga ilaa gaarsiinta." :
      "Our team works with the seller, checks the goods at our warehouse in China and arranges delivery by air or sea.",
    image: "inspection",
  };

  return (
    <>
      <section className="sf-wrap sf-section sf-story sf-enter">
        <div>
          <span className="market-kicker">{business ? (so ? "Ganacsatada" : "ChinaSuuq for business") : (so ? "Nagu saabsan" : "About ChinaSuuq")}</span>
          <h1 className="sf-title">{copy.title}<em>.</em></h1>
          <p className="sf-body">{copy.text}</p>
          <p id="benefits" className="sf-body">{copy.detail}</p>
          <Link className="sf-text-link" href="/#markets">
            {so ? "Fiiri suuqyada" : "Explore the markets"} <ArrowRight />
          </Link>
          <div className="sf-actions mt-7">
            {business ? (
              <button ref={trigger} onClick={() => setOpen(true)} className="sf-btn sf-orange">
                {so ? "Codso qiime jumlo" : "Request a B2B quote"} <ArrowRight />
              </button>
            ) : <Link className="sf-btn sf-orange" href="/#how-it-works">{t("nav.howItWorks")} <ArrowRight /></Link>}
            <a href={supportLink} className="sf-btn sf-outline" target="_blank" rel="noopener noreferrer">
              <MessageCircle /> WhatsApp
            </a>
          </div>
        </div>
        <div className="sf-frame">
          <Image alt="" width={1000} height={667} src={`/images/storefront/${copy.image}.webp`} loading="eager" />
        </div>
      </section>
      <Shipping />
      {open && <QuoteRequestModal open onClose={() => {
        setOpen(false);
        requestAnimationFrame(() => trigger.current?.focus());
      }} />}
    </>
  );
}
