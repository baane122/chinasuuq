"use client";

import Image from "next/image";
import { Download } from "lucide-react";
import { useI18n } from "@/lib/i18n";
import { androidDownload } from "@/lib/androidDownload";

export default function AppDownload({ unified = false }: { unified?: boolean }) {
  const { locale } = useI18n();
  const so = locale === "so";
  return (
    <section id="download" className="sf-download sf-reveal">
      <div className="sf-wrap">
        <div>
          <h2 className="sf-title">{so ? "Ka iibso taleefankaaga" : "Shop from your phone"}<em>.</em></h2>
          <p className="sf-body">{so ? "Qiimaha barbar dhig, dalbo oo rarkaaga kala soco abka ChinaSuuq." :
            "Compare prices, place orders and follow your deliveries in the ChinaSuuq app."}</p>
          <a href={androidDownload.href} download className="sf-btn sf-orange">
            <Download />{so ? "Degso abka Android" : "Download for Android"}
          </a>
          <small className="sf-download-build">
            Android {androidDownload.version} · {so ? "Dhismaha" : "Build"} {androidDownload.build} · {androidDownload.megabytes} MB
          </small>
        </div>
        <div className="sf-download-photo">
          {unified ? (
            <Image src="/images/unified/friends.webp" alt="" width={1120} height={1120} />
          ) : (
            <Image src="/images/storefront/app.webp" alt="" width={1152} height={768} />
          )}
        </div>
      </div>
    </section>
  );
}
