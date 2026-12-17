"use client";

import Image from "next/image";
import Link from "next/link";
import { ArrowRight, ArrowUpRight, ChevronDown, Minus, Plus, Search, X } from "lucide-react";
import { useEffect, useRef, useState, type MouseEvent } from "react";
import { useI18n } from "@/lib/i18n";
import { SOMALIA_PICKS, type SomaliaPick } from "@/lib/somaliaPicks";

const pageSize = 8;
const categories = [...new Map(SOMALIA_PICKS.map(p => [p.slug, p])).values()];
const normalize = (value: string) => value.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ").trim();
const index = SOMALIA_PICKS.map(p => ({
  product: p,
  text: normalize([p.title, p.titleSo, p.category, p.categorySo, p.description, p.descriptionSo].join(" ")),
}));

function Detail({ product, close }: { product: SomaliaPick; close: () => void }) {
  const { locale } = useI18n();
  const so = locale === "so";
  const [quantity, setQuantity] = useState("1");
  const units = Number(quantity);
  const valid = /^\d+$/.test(quantity) && units >= 1 && units <= 2147483647;

  return (
    <div className="sf-product-detail">
      <Image src={product.image} width={520} height={520} alt="" loading="eager" />
      <div>
        <small>{so ? product.categorySo : product.category}</small>
        <h3 id="product-title">{so ? product.titleSo : product.title}</h3>
        <p>{so ? product.descriptionSo : product.description}</p>
        <div className="sf-product-qty">
          <label htmlFor="product-qty">{so ? "Tirada" : "Quantity"}</label>
          <div>
            <button type="button" disabled={!valid || units <= 1}
              aria-label={so ? "Ka jar hal xabbo" : "Decrease quantity"}
              onClick={() => setQuantity(String(units - 1))}><Minus size={16} /></button>
            <input id="product-qty" inputMode="numeric" value={quantity} maxLength={10}
              aria-invalid={!valid} onChange={event => setQuantity(event.target.value)} />
            <button type="button" disabled={!valid || units >= 2147483647}
              aria-label={so ? "Ku dar hal xabbo" : "Increase quantity"}
              onClick={() => setQuantity(String(units + 1))}><Plus size={16} /></button>
          </div>
        </div>
        {!valid && <p role="alert">{so ? "Geli tiro dhan oo ka badan eber." : "Enter a whole number greater than zero."}</p>}
        <Link className="sf-btn sf-orange" prefetch={false} aria-disabled={!valid}
          href={`/quote/?product=${encodeURIComponent(product.id)}&qty=${valid ? units : 1}`}
          onClick={(event: MouseEvent<HTMLAnchorElement>) => { if (!valid) event.preventDefault(); }}
          onNavigate={close}>
          {so ? "Codso qiime" : "Request a quote"} <ArrowRight />
        </Link>
        <p className="sf-product-note">{so
          ? "Sawirku waa tusaale. Waxaan kuu xaqiijinaynaa nooca, qiimaha iyo rarka ka hor intaadan bixin."
          : "Image for reference. We’ll confirm the exact item, price and shipping before you pay."}</p>
      </div>
    </div>
  );
}

export default function TopPicks() {
  const { locale } = useI18n();
  const so = locale === "so";
  const [category, setCategory] = useState("");
  const [query, setQuery] = useState("");
  const [limit, setLimit] = useState(pageSize);
  const [selected, setSelected] = useState<SomaliaPick | null>(null);
  const dialog = useRef<HTMLDialogElement>(null);
  const search = useRef<HTMLInputElement>(null);
  const grid = useRef<HTMLUListElement>(null);
  const terms = normalize(query).split(" ");
  const results = index.filter(({ product, text }) =>
    (!category || product.slug === category) && terms.every(term => text.includes(term)));
  const showing = Math.min(limit, results.length);

  // Mount the accessible title before the browser moves focus to the dialog.
  useEffect(() => {
    if (selected) dialog.current?.showModal();
  }, [selected]);

  function clear() {
    setCategory("");
    setQuery("");
    setLimit(pageSize);
    search.current?.focus();
  }

  function more() {
    setLimit(limit + pageSize);
    requestAnimationFrame(() => grid.current?.children[limit]?.querySelector("button")?.focus());
  }

  return (
    <section id="products" className="sf-wrap sf-products" aria-labelledby="picks-title">
      <div className="sf-products-heading">
        <h2 id="picks-title" className="sf-title">
          {so ? "Alaab loo xulay Soomaaliya" : "Top picks for Somalia"}<em>.</em>
        </h2>
        <div className="sf-products-controls">
          <label>
            <Search aria-hidden="true" size={18} />
            <input id="product-search" ref={search} type="search" value={query}
              aria-label={so ? "Raadi alaab" : "Search products"}
              placeholder={so ? "Raadi alaab" : "Search products"}
              onChange={event => { setQuery(event.target.value); setLimit(pageSize); }} />
          </label>
          <label>
            <select id="product-category" value={category} aria-label={so ? "Qaybta alaabta" : "Product category"}
              onChange={event => { setCategory(event.target.value); setLimit(pageSize); }}>
              <option value="">{so ? "Dhammaan qaybaha" : "All categories"}</option>
              {categories.map(p => <option key={p.slug} value={p.slug}>{so ? p.categorySo : p.category}</option>)}
            </select>
            <ChevronDown aria-hidden="true" size={18} />
          </label>
        </div>
      </div>
      <span className="sr-only" role="status">
        {so ? `Waxaa la helay ${results.length} alaabood` : `${results.length} products found`}
      </span>
      {results.length ? (
        <ul className="sf-product-grid" ref={grid} id="product-grid">
          {results.slice(0, limit).map(({ product: p }) => (
            <li key={p.id}>
              <button type="button" data-product-id={p.id} aria-haspopup="dialog"
                onClick={() => setSelected(p)}>
                <span className="sf-product-image">
                  <Image src={p.image} width={360} height={360} alt="" />
                  <ArrowUpRight aria-hidden="true" />
                </span>
                <small>{so ? p.categorySo : p.category}</small>
                <strong>{so ? p.titleSo : p.title}</strong>
              </button>
            </li>
          ))}
        </ul>
      ) : (
        <div className="sf-product-empty">
          <h3>{so ? "Alaab u dhiganta lama helin" : "No matching products"}</h3>
          <button type="button" onClick={clear}>{so ? "Ka saar shaandhaynta" : "Clear filters"}</button>
          <Link href="/quote" className="sf-text-link">
            {so ? "Noo sheeg waxa aad rabto" : "Tell us what to source"} <ArrowRight />
          </Link>
        </div>
      )}
      {results.length > 0 && (
        <div className="sf-products-bottom">
          <span>{so ? `${showing} ka mid ah ${results.length}` : `${showing} of ${results.length} products`}</span>
          {showing < results.length && (
            <button type="button" className="sf-btn sf-outline" onClick={more} aria-controls="product-grid">
              {so ? "Muuji alaab kale" : "Show more products"} <Plus />
            </button>
          )}
          {(category || query) && (
            <button type="button" className="sf-product-reset" onClick={clear}>
              {so ? "Ka saar shaandhaynta" : "Clear filters"}
            </button>
          )}
        </div>
      )}
      <dialog ref={dialog} className="sf-product-dialog" aria-labelledby="product-title"
        onClick={event => { if (event.currentTarget === event.target) dialog.current?.close(); }}
        onClose={() => setSelected(null)}>
        <button type="button" className="sf-product-close" onClick={() => dialog.current?.close()}
          aria-label={so ? "Xir" : "Close"}><X size={20} /></button>
        {selected && <Detail key={selected.id} product={selected} close={() => dialog.current?.close()} />}
      </dialog>
    </section>
  );
}
