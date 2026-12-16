"use client";

import Image from "next/image";
import { Download } from "lucide-react";
import { useI18n } from "@/lib/i18n";

export default function AppDownload() {
  const { locale } = useI18n();
  const so = locale === "so";
  return (
    <section id="download" className="sf-download sf-reveal">
      <div className="sf-wrap">
        <div>
          <h2 className="sf-title">{so ? "Ka iibso taleefankaaga" : "Shop from your phone"}<em>.</em></h2>
          <p className="sf-body">{so ? "Qiimaha barbar dhig, dalbo oo rarkaaga kala soco abka ChinaSuuq." :
            "Compare prices, place orders and follow your deliveries in the ChinaSuuq app."}</p>
          <a href="/app/chinasuuq.apk" download className="sf-btn sf-orange">
            <Download />{so ? "Degso abka Android" : "Download for Android"}
          </a>
        </div>
        <div className="sf-download-photo">
          <Image src="/images/storefront/app.webp" alt="" width={1152} height={768} />
        </div>
      </div>
    </section>
  );
}
