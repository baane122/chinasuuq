import { Platform } from "react-native";
import { Image } from "expo-image";
import type { BasketReview } from "./basketReview";

const esc = (text: string) => text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;")
  .replace(/"/g, "&quot;").replace(/'/g, "&#39;");

// Reuse the image already displayed by the app. Neither the PDF nor its renderer
// is given a product URL, cookies or access to arbitrary paths from a listing.
async function thumbnail(url: string): Promise<string> {
  if (!url) return "";
  try {
    if (Platform.OS === "web") {
      const cached = Array.from(document.images).find(img => img.currentSrc === url && img.naturalWidth);
      if (!cached) return "";
      const canvas = document.createElement("canvas");
      const factor = Math.min(1, 180 / Math.max(cached.naturalWidth, cached.naturalHeight));
      canvas.width = Math.max(1, Math.round(cached.naturalWidth * factor));
      canvas.height = Math.max(1, Math.round(cached.naturalHeight * factor));
      const context = canvas.getContext("2d");
      if (!context) return "";
      context.drawImage(cached, 0, 0, canvas.width, canvas.height);
      return canvas.toDataURL("image/jpeg", 0.84).split(",")[1] || "";
    }
    const cached = await Image.getCachePathAsync(url);
    if (!cached) return "";
    const { ImageManipulator, SaveFormat } = await import("expo-image-manipulator");
    const source = cached.startsWith("/") ? "file://" + cached : cached;
    const asset = await Image.loadAsync(source, { maxWidth: 180, maxHeight: 180 });
    try {
      const context = ImageManipulator.manipulate(asset);
      try {
        const resized = await context.renderAsync();
        try {
          const result = await resized.saveAsync({ format: SaveFormat.JPEG, compress: 0.84, base64: true });
          return result.base64 || "";
        } finally { resized.release(); }
      } finally { context.release(); }
    } finally { asset.release(); }
  } catch {
    // A missing photo must not remove a product from a quote.
    return "";
  }
}

export function basketDocument(r: BasketReview, reference: string, photos: readonly string[]) {
  const l = (en: string, so: string) => r.so ? so : en;
  const rows = r.lines.map((line, i) => {
    const jpeg = photos[i];
    const art = jpeg && jpeg.length < 160000 && /^[a-z0-9+/]+=*$/i.test(jpeg)
      ? `<img alt="" src="data:image/jpeg;base64,${jpeg}">`
      : `<span class="fallback">#${i + 1}</span>`;
    return `<tr><td class="art">${art}</td><td><b>${esc(line.title)}</b>
      <small>${esc([line.source, line.variant].filter(Boolean).join(" · "))}</small></td>
      <td class="num">${line.quantity} × ${esc(line.each)}</td><td class="num"><b>${esc(line.amount)}</b></td></tr>`;
  }).join("");
  return `<!doctype html><html lang="${r.so ? "so" : "en"}"><head>
    <meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
    <meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; img-src data:">
    <title>ChinaSuuq ${esc(reference)}</title><style>
    @page{size:A4;margin:14mm}*{box-sizing:border-box}body{font:14px/1.45 -apple-system,Arial,sans-serif;color:#191816;margin:0;-webkit-print-color-adjust:exact;print-color-adjust:exact}
    header{padding:18px 22px;background:#fff0df;border-radius:16px;border-top:4px solid #ff690f}
    .brand{font-size:29px;font-weight:800;letter-spacing:-1.7px}.brand i{font-style:normal;color:#ff690f}
    h1{margin:14px 0 3px;font-size:23px;line-height:1.18}aside{float:right;text-align:right}
    table{width:100%;border-collapse:collapse;margin-top:15px}thead{display:table-header-group}
    th,td{padding:10px 5px;border-bottom:1px solid #ebe4db;text-align:left;vertical-align:middle;overflow-wrap:anywhere}
    th,small,footer{font-size:12px;color:#605951}small{display:block;margin-top:5px}tr,header,section{break-inside:avoid;page-break-inside:avoid}
    .art{width:70px}img,.fallback{display:block;width:58px;height:58px;object-fit:contain;border-radius:10px;text-align:center;background:#fff4e9;line-height:58px}
    .num{white-space:nowrap;text-align:right}section{margin-top:18px}p{margin:0;padding:6px 8px}
    p:last-of-type{font-size:17px;font-weight:bold;border-radius:9px;background:#fff0df;padding:12px 8px;margin-top:6px}
    p b{float:right}footer{padding:14px 8px;line-height:1.55}
    </style></head><body><header><aside>${esc(reference)}<br>${l("Unpaid draft","Lama bixin")}</aside>
    <div class="brand">China<i>Suuq</i></div><h1>${esc(r.title)}</h1>
    ${esc(r.city)} · ${esc(r.method)} · USD</header>
    <table><thead><tr><th colspan="2">${l("Product","Alaab")}</th><th class="num">${l("Qty × unit","Tiro × qiime")}</th>
    <th class="num">${l("Amount","Wadar")}</th></tr></thead><tbody>${rows}</tbody></table>
    <section>${r.rows.map(([label,value])=>`<p><b>${esc(value)}</b>${esc(label)}</p>`).join("")}
    <footer>${esc(r.notice)}<br>${esc(r.note)}</footer></section></body></html>`;
}

export async function shareBasketPdf(r: BasketReview, reference: string) {
  if (!r.lines.length || r.invalidQuantity || r.basket.kind === "short") throw new Error("Invalid basket");
  const photos: string[] = [];
  // Decode one product at a time to bound peak memory on lower-end phones.
  for (const line of r.lines) photos.push(await thumbnail(line.image));
  const html = basketDocument(r, reference, photos);
  if (Platform.OS === "web") {
    // Expo's web printToFileAsync prints the entire current page. Isolate the receipt.
    const frame = document.createElement("iframe");
    frame.style.cssText = "position:fixed;left:-2000px;top:0;width:800px;height:1100px;border:0";
    frame.setAttribute("aria-hidden", "true");
    await new Promise<void>((resolve, reject) => {
      frame.onload = () => {
        try {
          if (!frame.contentWindow) throw new Error("No print window");
          frame.contentWindow.print();
          resolve();
        } catch (error) { reject(error); }
        finally { setTimeout(() => frame.remove(), 1000); }
      };
      frame.srcdoc = html;
      document.body.appendChild(frame);
    });
    return;
  }
  const [Print, Sharing] = await Promise.all([import("expo-print"), import("expo-sharing")]);
  if (!await Sharing.isAvailableAsync()) throw new Error("Sharing unavailable");
  const file = await Print.printToFileAsync({ html, width: 595, height: 842 });
  await Sharing.shareAsync(file.uri, {
    mimeType: "application/pdf", UTI: "com.adobe.pdf", dialogTitle: "ChinaSuuq · " + reference,
  });
}
