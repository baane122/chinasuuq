"use client";

import { useMemo, useState } from "react";
import Image from "next/image";
import { ArrowUpRight, FilePlus2, Search, X } from "lucide-react";
import { SidePanel } from "@/components/admin/ui";
import { SOMALIA_PICKS, type SomaliaPick } from "@/lib/somaliaPicks";
import { searchPicks } from "./recommendations";
import styles from "./merchandise.module.css";

const groups = Array.from(new Map(SOMALIA_PICKS.map((item) => [item.slug, item])).values());
const byCategory = new Map(groups.map((group) => [group.slug, SOMALIA_PICKS.filter((item) => item.slug === group.slug)]));
// Show a mix of categories above the fold, even if the source is grouped.
const assortment = Array.from({ length: Math.max(0, ...Array.from(byCategory.values(), (items) => items.length)) },
  (_, rank) => groups.flatMap((g) => byCategory.get(g.slug)?.slice(rank, rank + 1) ?? [])
).flat();

export function PicksSwatches() {
  return (
    <span className={styles.swatches} aria-hidden="true">
      {assortment.slice(0, 3).map((item) => (
        <Image key={item.id} src={item.image} alt="" width={30} height={30} unoptimized />
      ))}
    </span>
  );
}

export default function SomaliaCollection({ category, onCategory, onDraft, canEdit }: {
  category: string;
  onCategory: (category: string) => void;
  onDraft: (pick: SomaliaPick) => void;
  canEdit: boolean;
}) {
  const [query, setQuery] = useState("");
  const [preview, setPreview] = useState<SomaliaPick | null>(null);
  const current = byCategory.has(category) ? category : "";
  const matches = useMemo(() => searchPicks(assortment, current, query), [current, query]);

  return (
    <section aria-label="Somalia product ideas" className={styles.collection}>
      <div className={styles.intro}>
        <div>
          <h2>Selected for Somalia</h2>
          <p>{assortment.length} sourcing ideas across {groups.length} categories. Prices and stock need supplier confirmation.</p>
        </div>
        <div className={styles.search}>
          <Search aria-hidden size={17} />
          <input className="admin-input" type="search" value={query} aria-label="Search product ideas"
            placeholder="Search in English or Somali" onChange={(e) => setQuery(e.target.value)} />
        </div>
      </div>

      <div className={styles.groups} role="group" aria-label="Filter product ideas by category">
        <button aria-pressed={!current} onClick={() => onCategory("")}>All ideas</button>
        {groups.map((g) => (
          <button key={g.slug} onClick={() => onCategory(g.slug)} aria-pressed={g.slug === current}
            title={g.categorySo}>{g.category}</button>
        ))}
      </div>
      <div className={styles.summary}>
        <span role="status">{matches.length} {matches.length === 1 ? "idea" : "ideas"}</span>
        {(current || query) && <button onClick={() => { setQuery(""); onCategory(""); }}><X aria-hidden size={14} /> Reset</button>}
      </div>
      {matches.length ? (
        <div className={styles.assortment}>
          {matches.map((item) => (
            <button key={item.id} className={styles.tile} onClick={() => setPreview(item)}
              aria-label={`Preview ${item.title}`} aria-haspopup="dialog">
              <span className={styles.photo}>
                <Image src={item.image} fill alt="" unoptimized loading="lazy" />
                <span className={styles.open}><ArrowUpRight aria-hidden size={17} /></span>
              </span>
              <span className={styles.caption}>
                <span className={styles.kicker}>{item.category}</span>
                <strong>{item.title}</strong>
                <span lang="so">{item.titleSo}</span>
              </span>
            </button>
          ))}
        </div>
      ) : (
        <div className={styles.empty}>
          <h3>No matching ideas</h3>
          <p>Try another category or search in Somali.</p>
          <button className="admin-btn-outline" onClick={() => { setQuery(""); onCategory(""); }}>Show all ideas</button>
        </div>
      )}
      {preview && (
        <SidePanel open onClose={() => setPreview(null)} title={preview.title}
          subtitle={preview.category + " · " + preview.categorySo}
          footer={<div className="flex flex-wrap items-center justify-end gap-2">
            <button className="admin-btn-ghost" onClick={() => setPreview(null)}>Back to picks</button>
            {canEdit && <button className="admin-btn-primary" onClick={() => { onDraft(preview); setPreview(null); }}>
              <FilePlus2 size={16} aria-hidden /> Use as draft
            </button>}
          </div>}>
          <article className={styles.preview}>
            <div className={styles.photo}>
              <Image src={preview.image} fill unoptimized alt={preview.title} />
            </div>
            <div>
              <h3>{preview.title}</h3>
              <p>{preview.description}</p>
            </div>
            <div lang="so">
              <h3>{preview.titleSo}</h3>
              <p>{preview.descriptionSo}</p>
            </div>
            <aside>
              <strong>Before listing</strong>
              <p>Confirm the supplier, price, minimum order and stock. Check the reference image against the product you will supply.</p>
            </aside>
          </article>
        </SidePanel>
      )}
    </section>
  );
}
