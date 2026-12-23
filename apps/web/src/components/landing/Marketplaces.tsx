"use client";

import Image from "next/image";
import Link from "next/link";
import { ArrowUpRight } from "lucide-react";
import { useI18n } from "@/lib/i18n";
import type { LandingContent } from "@/lib/landingContent";
import { unifiedMarkets } from "@/lib/unifiedMarkets";
export default function Marketplaces({ featured = "1688" }: { featured?: LandingContent["featuredMarket"] }) {
  const so = useI18n().locale === "so";
  return (
    <section id="markets" className="market-strip" aria-label={so ? "Suuqyada" : "Marketplaces"}>
      <div className="sf-wrap">
        <h2>{so ? "Ka codso qiime" : "Get a quote from"}</h2>
        {[...unifiedMarkets].sort((a, b) => Number(b.id === featured) - Number(a.id === featured)).map(({ id, name }) => {
          return <Link key={id} href={`/quote/?mp=${id}`} aria-label={so ? `Qiime ka codso ${name}` : `Get a quote from ${name}`}>
            {id === "alibaba" ? <i aria-hidden="true">A</i> :
              <Image src={`/markets/${id}.webp`} alt="" width={36} height={36} />}
            <span>{name}</span><ArrowUpRight aria-hidden="true" />
          </Link>;
        })}
      </div>
    </section>
  );
}
