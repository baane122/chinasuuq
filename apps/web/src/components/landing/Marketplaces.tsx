"use client";

import Image from "next/image";
import Link from "next/link";
import { ArrowUpRight } from "lucide-react";
import { useI18n } from "@/lib/i18n";
import { MARKETPLACE_CATALOG } from "@/lib/marketplaces";

export default function Marketplaces() {
  const { locale } = useI18n();
  const so = locale === "so";
  return (
    <section className="sf-markets" aria-label={so ? "Suuqyada" : "Marketplaces"}>
      <div className="sf-wrap">
        <h2>{so ? "Ka iibso" : "Shop from"}</h2>
        {MARKETPLACE_CATALOG.map(({ id, name, icon }) => (
          <Link key={id} href={`/quote?mp=${id}`}
            aria-label={so ? `Qiime ka codso ${name}` : `Get a quote from ${name}`}>
            <Image src={icon} alt="" width={28} height={28} />
            <span>
              {id === "chinagoods" ? "ChinaGoods" : id === "dollarstore" ? "$1 Store" : name}
              <ArrowUpRight aria-hidden="true" size={15} />
            </span>
          </Link>
        ))}
      </div>
    </section>
  );
}
