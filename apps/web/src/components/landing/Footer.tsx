"use client";

import Image from "next/image";
import Link from "next/link";
import { ArrowUp, Mail, MessageCircle } from "lucide-react";
import { useI18n } from "@/lib/i18n";
import { waLink } from "@/lib/whatsapp";

export default function Footer() {
  const { locale, t } = useI18n();
  const so = locale === "so";
  return (
    <footer className="sf-footer">
      <div className="sf-wrap">
        <div className="sf-foot-links">
          <Link className="sf-brand" href="/" aria-label="ChinaSuuq">
            <Image src="/images/logo/chinasuuq-logo.jpg" alt="ChinaSuuq" width={52} height={46} className="sf-logo" />
          </Link>
          <nav aria-label={so ? "Adeegyada" : "Services"}>
            <Link href="/about">{t("footer.about")}</Link>
            <Link href="/business">{t("footer.wholesale")}</Link>
            <Link href="/quote">{t("nav.getQuote")}</Link>
            <Link href="/track">{t("nav.trackOrder")}</Link>
            <Link href="/help">{t("footer.help")}</Link>
          </nav>
          <div>
            <a href={waLink()} target="_blank" rel="noopener noreferrer"><MessageCircle /> WhatsApp</a>
            <a href="mailto:info@chinasuuq.com"><Mail /> info@chinasuuq.com</a>
          </div>
        </div>
        <div className="sf-bottom">
          <span>{t("footer.copyright")}</span>
          <a href="#main">{so ? "Kor u noqo" : "Back to top"} <ArrowUp /></a>
        </div>
      </div>
    </footer>
  );
}
