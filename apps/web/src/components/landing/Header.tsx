"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import Image from "next/image";
import { usePathname } from "next/navigation";
import { ArrowUpRight, Download, Globe2, Menu, X } from "lucide-react";
import { useI18n } from "@/lib/i18n";
import { androidDownload } from "@/lib/androidDownload";

const sections = [
  { id: "home", en: "Home", so: "Hore" },
  { id: "markets", en: "Markets", so: "Suuqyada" },
  { id: "how-it-works", en: "How it works", so: "Sida ay u shaqayso" },
  { id: "shipping", en: "Shipping", so: "Rarka" },
  { id: "track", en: "Track order", so: "Raac dalabka" },
];

export default function Header() {
  const { t, locale, setLocale } = useI18n();
  const so = locale === "so";
  const path = usePathname().replace(/\/$/, "");
  const [open, setOpen] = useState(false);
  const [current, setCurrent] = useState("home");
  const toggle = useRef<HTMLButtonElement>(null);
  const header = useRef<HTMLElement>(null);
  const close = () => setOpen(false);

  useEffect(() => {
    if (path) return;
    let frame = 0;
    const update = () => {
      frame = 0;
      // The marketplace strip is shorter than a typical viewport. Keep it
      // selected after an anchor jump until its bottom passes the header.
      const edge = (header.current?.getBoundingClientRect().bottom ?? 74) + 8;
      const active = sections.find(({ id }) => {
        const rect = document.getElementById(id)?.getBoundingClientRect();
        return rect && rect.top <= edge && rect.bottom > edge;
      });
      setCurrent(active?.id ?? "");
    };
    const schedule = () => { if (!frame) frame = requestAnimationFrame(update); };
    schedule();
    window.addEventListener("scroll", schedule, { passive: true });
    window.addEventListener("resize", schedule);
    return () => {
      cancelAnimationFrame(frame);
      window.removeEventListener("scroll", schedule);
      window.removeEventListener("resize", schedule);
    };
  }, [path]);

  useEffect(() => {
    if (!open) return;
    const media = window.matchMedia("(min-width: 60rem)");
    const key = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        close();
        toggle.current?.focus();
      }
    };
    const outside = (event: Event) => {
      if (!header.current?.contains(event.target as Node)) close();
    };
    media.addEventListener("change", close);
    document.addEventListener("keydown", key);
    document.addEventListener("pointerdown", outside);
    document.addEventListener("focusin", outside);
    return () => {
      media.removeEventListener("change", close);
      document.removeEventListener("keydown", key);
      document.removeEventListener("pointerdown", outside);
      document.removeEventListener("focusin", outside);
    };
  }, [open]);

  const links = sections.map((section) => (
    <Link key={section.id} href={section.id === "track" ? "/track/" : section.id === "home" && path ? "/" : "/#" + section.id}
      aria-current={(path ? path === "/" + section.id : current === section.id) ? "location" : undefined}
      onClick={close}>
      {section[locale]}
    </Link>
  ));

  return (
    <header ref={header} className="sf-header">
      <a href="#main" className="sf-skip">{so ? "U gudub bogga" : "Skip to content"}</a>
      <div className="sf-wrap sf-head-inner">
        <Link className="sf-brand" href="/" onClick={close} aria-label="ChinaSuuq">
          <span className="cs-wordmark" aria-hidden="true">
              <Image src="/icons/chinasuuq-96.png" alt="" width={44} height={44} loading="eager" />
              <span>China<b>Suuq</b></span>
            </span>
        </Link>
        <nav className="sf-nav" aria-label={so ? "Liiska guud" : "Main"}>{links}</nav>
        <div className="sf-tools">
          <button className="sf-lang" onClick={() => setLocale(so ? "en" : "so")}
            aria-label={so ? "U beddel Ingiriisi" : "Switch language to Somali"}
            title={so ? "English" : "Soomaali"}>
            <Globe2 size={18} />{locale.toUpperCase()}
          </button>
          <a href={androidDownload.href} download onClick={close} className="sf-btn sf-ink"
            aria-label={so ? "Degso abka Android" : "Download Android app"}>
            <Download size={17} />{so ? "Degso abka" : "Get the app"}
          </a>
          <button ref={toggle} onClick={() => setOpen(!open)} aria-label={so ? "Fur ama xir liiska" : "Toggle menu"}
            aria-controls="mobile-nav" aria-expanded={open} className="sf-menu">
            {open ? <X /> : <Menu />}
          </button>
        </div>
      </div>
      <nav id="mobile-nav" hidden={!open} aria-label={so ? "Liiska taleefanka" : "Mobile"}>
        {links}
        <a className="market-mobile-download" href={androidDownload.href} download onClick={close}>{so ? "Degso abka Android" : "Get the Android app"} <Download size={18}/></a>
        <Link href="/quote" onClick={close}>{t("nav.getQuote")} <ArrowUpRight size={18} /></Link>
      </nav>
    </header>
  );
}
