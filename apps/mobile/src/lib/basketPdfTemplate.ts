import type { BasketReview } from "./basketReview";

const esc = (text: string) => text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;")
  .replace(/"/g, "&quot;").replace(/'/g, "&#39;");

function photo(jpeg: string | undefined, fallback: string) {
  return jpeg && jpeg.length <= 96_000 && /^\/9j\/[a-z0-9+/]+={0,2}$/i.test(jpeg)
    ? `<img alt="" src="data:image/jpeg;base64,${jpeg}">` : fallback;
}

// This template has no network dependencies. Keep it independent of React Native
// so the same A4 output can be tested in print preview and mobile share flows.
export function basketDocument(
  r: BasketReview, reference: string,
  photos: readonly string[], logo = "",
) {
  const l = (en: string, so: string) => r.so ? so : en;
  const pieces = r.supplierUnits ? r.lines.length : r.pieces;
  const rows = r.lines.map((line, i) => {
    const art = photo(photos[i], `<span class="fallback">#${i + 1}</span>`);
    const details = [line.source, line.variant].filter(Boolean).join(" · ");
    return `<tr><td class="art">${art}</td>
      <td><b dir="auto">${esc(line.title)}</b>${details ? `<small dir="auto">${esc(details)}</small>` : ""}</td>
      <td class="num">${esc(String(line.quantity))}</td>
      <td class="num">${line.approximate ? "≈" : ""}${esc(line.each)}</td>
      <td class="num"><b>${esc(line.amount)}</b></td></tr>`;
  }).join("");

  const [goods, fee, freight] = r.rows;
  const total = r.rows[r.rows.length - 1];
  const amount = ([label, value]: string[], cls = "") =>
    `<div class="amount ${cls}"><span>${esc(label)}</span><b>${esc(value)}</b></div>`;
  const subtotal = r.subtotalWithFee
    ? amount([l("Goods + fee", "Alaabta + khidmadda"), r.subtotalWithFee], r.freight === null ? "key" : "subtotal")
    : "";
  const marked = photo(logo, '<b>China<span>Suuq</span></b>');
  const units = r.supplierUnits ? l(pieces === 1 ? "product" : "products", "nooc")
    : pieces === 1 ? l("piece", "xabbo") : l("pieces", "xabbo");
  const routeIcon = r.mode === "sea"
    ? '<path d="M5 14V7h14v7M9 7V3h6v4m-10 11-2-5 9-3 9 3-2 5M2 20q3 2 5 0 2 2 5 0 3 2 5 0 2 2 5 0"/>'
    : '<path d="m3 16 3 1 9-8-11-4 2-2 13 2 2-2q3-1 2 2l-3 4 1 12-2 1-4-10-7 7 1 3-1 1-6-6z"/>';

  return `<!doctype html><html lang="${r.so ? "so" : "en"}"><head>
    <meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
    <meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; img-src data:">
    <title>ChinaSuuq · ${esc(reference)}</title><style>
    @page{size:A4;margin:12mm}
    *{box-sizing:border-box}body{margin:0;padding:4px;color:#241d19;background:#fff;
      font:14px/1.4 -apple-system,BlinkMacSystemFont,"Helvetica Neue",Arial,sans-serif;
      -webkit-print-color-adjust:exact;print-color-adjust:exact;font-variant-numeric:tabular-nums}
    header,tr,section,.route,footer{break-inside:avoid;page-break-inside:avoid}
    header,.route,.journey,section,.amount,footer{display:flex;align-items:center;justify-content:space-between}
    header{padding:18px 0 16px;border-top:5px solid #ff690f}
    header .label,.kind{font-size:11px;font-weight:700;letter-spacing:1.2px;text-transform:uppercase}
    .label{color:#a54100}h1{font-size:32px;line-height:1.1;margin:6px 0;letter-spacing:-1.2px}
    .ref{font-weight:600;color:#625650;letter-spacing:.45px;font-size:13px}
    .brand img{width:105px;height:94px;object-fit:contain;display:block}.brand b{font-size:21px;letter-spacing:-1px}
    .brand span{color:#ff690f}
    .route{border-radius:16px;background:linear-gradient(105deg,#fff6eb,#ffe8d6);
      border:1px solid #ffd9bd;padding:16px 20px;gap:16px}
    .kind{color:#7c4c31;letter-spacing:.9px;font-size:10.5px;display:block;margin-bottom:3px}
    .route b{font-size:16px}.journey{flex:1;justify-content:flex-start;gap:13px}
    .path{flex:1;max-width:130px;min-width:50px;display:flex;align-items:center;color:#bd4905}
    .path:before,.path:after{content:"";flex:1;border-bottom:1.5px dashed #c7743c}
    .path svg{margin:0 6px}.route .end{text-align:right;border-left:1px solid #f4c4a1;padding-left:18px}
    table{width:100%;border-collapse:collapse;table-layout:fixed;margin:17px 0 0}
    thead{display:table-header-group}
    th,td{text-align:left;vertical-align:middle;overflow-wrap:anywhere;padding:12px 6px;border-bottom:1px solid #ede4dd}
    th{color:#736660;font-size:11px;text-transform:uppercase;letter-spacing:.65px;border-bottom:1px solid #d7cbc1}
    .num{text-align:right}td.num:last-child{font-size:16px;letter-spacing:-.25px}
    td b{font-size:15px;line-height:1.25}td.num b{font-size:inherit}td.art{padding-left:0}
    small{display:block;margin-top:5px;color:#756a63;font-size:12px;line-height:1.4}
    .art img,.fallback{display:block;width:78px;height:78px;object-fit:contain;border-radius:13px;
      background:#fff5eb;text-align:center;line-height:78px;font-weight:700;color:#8f400d}
    section{margin:22px 0 0;align-items:flex-start;gap:20px}
    aside{flex:1;color:#655a54;font-size:12.5px;line-height:1.55;padding:5px 2px 0;overflow-wrap:anywhere}
    aside b{font-size:14px;color:#2e251e}
    p{margin:7px 0 0}.totals{width:52%;max-width:365px;border:1px solid #efdfd2;border-radius:16px;
      background:#fffaf6;padding:10px;overflow-wrap:anywhere}
    .amount{padding:6px 8px;gap:8px;font-size:13px;color:#5c514a}.amount b{color:#291e16;text-align:right;font-size:14px}
    .subtotal{border-top:1px solid #eddfd3;margin-top:4px;padding-top:10px}
    .key{background:#ff690f;border-radius:10px;padding:12px 10px;color:#28160b;font-weight:700;margin:6px 0}
    .key b{font-size:20px;letter-spacing:-.45px}
    footer{border-top:1px solid #e8ddd6;margin-top:26px;padding:12px 0;color:#776a61;font-size:12px}
    footer b{color:#342a23}footer b span{color:#bc4d0a}
    @media(max-width:620px){
      header{padding:10px 0}.brand img{width:86px;height:77px}h1{font-size:26px}
      table{margin-top:8px}th,td{padding:8px 5px}th{letter-spacing:.25px}
      section{margin-top:14px;gap:14px}aside{font-size:12px;line-height:1.4}
      .amount{padding:5px}.key{padding:10px 7px}footer{margin-top:12px;padding:9px 0}
      .route{padding:12px 10px;gap:10px}.journey{gap:8px}.route b{font-size:14px}
      .route .end{padding-left:9px}.amount{font-size:12px}.key b{font-size:17px}
      .art img,.fallback{width:64px;height:64px;line-height:64px}td b,td.num,td.num:last-child{font-size:13px}}
    </style></head>
    <body><header><div><div class="label">${l("Unpaid draft","Lacag lama bixin")} · USD</div>
    <h1>${esc(r.title)}</h1><div class="ref">${esc(reference)}</div></div>
    <div class="brand">${marked}</div></header>
    <div class="route">
      <div class="journey"><div><span class="kind">${l("From","Laga soo dirayo")}</span><b>${l("China","Shiinaha")}</b></div>
        <div class="path"><svg width="24" height="24" viewBox="0 0 25 25" fill="none" stroke="currentColor" stroke-width="1.65" stroke-linecap="round" stroke-linejoin="round">${routeIcon}</svg></div>
        <div><span class="kind">${l("Destination","Goobta")}</span><b>${esc(r.city)}</b></div>
      </div>
      <div class="end"><span class="kind">${l("Shipping","Rarista")}</span><b>${esc(r.method)}</b></div>
      <div class="end"><span class="kind">${l("Quantity","Tirada")}</span><b>${esc(String(pieces))} ${units}</b></div>
    </div>
    <table><colgroup><col style="width:14%"><col style="width:37%"><col style="width:10%"><col style="width:18%"><col style="width:21%"></colgroup>
      <thead><tr><th colspan="2">${l("Product","Alaabta")}</th><th class="num">${l("Qty","Tiro")}</th>
      <th class="num">${l("Unit price¹","Qiimaha xabbada¹")}</th><th class="num">${l("Amount","Wadar")}</th></tr></thead>
      <tbody>${rows}</tbody></table>
    <section>
      <aside><b>${l("Before payment","Ka hor bixinta lacagta")}</b><p>${esc(r.note)}</p>
      <p>${esc(r.notice)}</p>
      <p>¹ ${l("Unit prices are rounded for display.", "Qiimaha xabbada waa la soo koobay.")}</p></aside>
      <div class="totals">${amount(goods)}${amount(fee)}
        ${subtotal}
        ${amount(freight)}${amount(total, r.freight === null || !r.subtotalWithFee ? "" : "key")}
      </div>
    </section>
    <footer><b>China<span>Suuq</span>.com</b><span>${esc(reference)} · USD</span></footer></body></html>`;
}
