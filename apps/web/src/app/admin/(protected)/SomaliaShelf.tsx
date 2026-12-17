"use client";

import Link from "next/link";
import { ArrowUpRight, ChevronLeft, ChevronRight } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { SOMALIA_PICKS } from "@/lib/somaliaPicks";

const groups = SOMALIA_PICKS.filter((item, index, items) =>
  items.findIndex((other) => other.slug === item.slug) === index
);
const destination = "/admin/products/?collection=somalia";

export function SomaliaShelf({ compact = false }: { compact?: boolean }) {
  const track = useRef<HTMLDivElement>(null);
  const [edges, setEdges] = useState({ start: true, end: false });

  useEffect(() => {
    const el = track.current;
    if (!el) return;
    const update = () => {
      const start = el.scrollLeft <= 1;
      const end = el.scrollWidth - el.clientWidth - el.scrollLeft <= 1;
      setEdges((prior) => prior.start === start && prior.end === end ? prior : { start, end });
    };
    const resize = new ResizeObserver(update);
    resize.observe(el);
    el.addEventListener("scroll", update, { passive: true });
    return () => {
      resize.disconnect();
      el.removeEventListener("scroll", update);
    };
  }, []);

  function step(direction: number) {
    const el = track.current;
    if (!el) return;
    el.scrollBy({
      left: direction * el.clientWidth * .82,
      behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "instant" : "smooth",
    });
  }

  if (!groups.length) return null;

  return (
    <section className="admin-card desk-picks" data-compact={compact || undefined} aria-labelledby="picks-heading">
      <header>
        <div>
          <h2 id="picks-heading">Somalia picks</h2>
          {!compact && <p>{SOMALIA_PICKS.length} sourcing ideas across {groups.length} categories</p>}
        </div>
        <div className="flex items-center gap-1">
          <Link href={destination}>Browse all <ArrowUpRight size={15} /></Link>
          <button type="button" className="admin-icon-btn" aria-label="Previous categories" disabled={edges.start} onClick={() => step(-1)}>
            <ChevronLeft size={17} />
          </button>
          <button type="button" className="admin-icon-btn" aria-label="Next categories" disabled={edges.end} onClick={() => step(1)}>
            <ChevronRight size={17} />
          </button>
        </div>
      </header>
      <div ref={track} className="desk-picks-track">
        {groups.map(({slug, image, category, title}) => (
          <Link href={destination + "&group=" + encodeURIComponent(slug)} key={slug} prefetch={false}>
            <div><img src={image} alt={compact ? "" : title} loading="lazy" decoding="async" /></div>
            <strong>{compact ? title : category}</strong>
          </Link>
        ))}
      </div>
    </section>
  );
}
