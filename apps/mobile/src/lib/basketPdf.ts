import { Platform } from "react-native";
import { Image } from "expo-image";
import { Asset, type VirtualAssetModule } from "expo-asset";
import type { BasketReview } from "./basketReview";
import { basketDocument } from "./basketPdfTemplate";

export { basketDocument } from "./basketPdfTemplate";

type PhotoSource = number | string | VirtualAssetModule;
const LOGO: PhotoSource = require("../../assets/images/logo.jpg");
const SIZE = 240;
const MAX_JPEG = 96_000;

// An existing cached listing may come from another supplier. Only fetch a cold
// image from a known public product host, never from an arbitrary listing URL.
function canLoad(url: URL) {
  return ["alicdn.com", "yiwugo.com", "yiwugou.com", "chinagoods.com", "chinasuuq.com"]
    .some(host => url.hostname === host || url.hostname.endsWith("." + host));
}

async function webJpeg(uri: string, mayLoad: boolean) {
  const cached = Array.from(document.images).find(img =>
    img.currentSrc === uri && img.naturalWidth > 0 && img.naturalHeight > 0);
  let image = cached;
  if (!image || (mayLoad && new URL(uri, location.href).origin !== location.origin && !image.crossOrigin)) {
    if (!mayLoad) return "";
    image = new window.Image();
    image.crossOrigin = "anonymous";
    image.referrerPolicy = "no-referrer";
    image.src = uri;
    await image.decode();
  }
  const canvas = document.createElement("canvas");
  const factor = Math.min(1, SIZE / Math.max(image.naturalWidth, image.naturalHeight));
  canvas.width = Math.max(1, Math.round(image.naturalWidth * factor));
  canvas.height = Math.max(1, Math.round(image.naturalHeight * factor));
  const context = canvas.getContext("2d");
  if (!context) return "";
  context.fillStyle = "#fff";
  context.fillRect(0, 0, canvas.width, canvas.height);
  context.drawImage(image, 0, 0, canvas.width, canvas.height);
  return canvas.toDataURL("image/jpeg", 0.86).split(",")[1] || "";
}

async function encodeImage(source: PhotoSource) {
  let uri: string;
  if (Platform.OS === "web" && typeof source !== "string") {
    // Web Metro emits {uri, width, height} for static images. Native builds
    // use the numeric registry ID instead.
    const { uri } = Asset.fromModule(source);
    const url = new URL(uri, location.href);
    if (url.origin !== location.origin && !/^data:image\/(jpeg|png|webp);base64,/i.test(uri)) return "";
    return webJpeg(url.href, true);
  }
  if (typeof source === "number") {
    const module = Asset.fromModule(source);
    // Expo Go resolves published assets to local files. Android can also
    // provide a drawable resource, which expo-image accepts directly.
    const resolved = await module.downloadAsync();
    uri = resolved.localUri || resolved.uri;
  } else {
    if (typeof source !== "string" || !source || source.length > 2048) return "";
    const url = new URL(source);
    if (url.protocol !== "https:" || url.username || url.password || url.port) return "";
    if (Platform.OS === "web") return webJpeg(source, canLoad(url));
    const cached = await Image.getCachePathAsync(source);
    if (!cached && !canLoad(url)) return "";
    uri = cached?.startsWith("/") ? "file://" + cached : cached || source;
  }

  const { ImageManipulator, SaveFormat } = await import("expo-image-manipulator");
  const bounds = { maxWidth: SIZE, maxHeight: SIZE };
  const image = await Image.loadAsync(uri, bounds);
  try {
    const context = ImageManipulator.manipulate(image, bounds);
    try {
      const resized = await context.renderAsync();
      try {
        const result = await resized.saveAsync({ format: SaveFormat.JPEG, compress: 0.86, base64: true });
        return result.base64 || "";
      } finally { resized.release(); }
    } finally { context.release(); }
  } finally { image.release(); }
}

// Re-encode pixels only. Neither the document nor the recipient gets an image
// URL, local path, credentials, or the original camera metadata.
export function thumbnail(source: PhotoSource): Promise<string> {
  return timedJpeg(source, 3000);
}

async function timedJpeg(source: PhotoSource, timeout: number): Promise<string> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    const jpeg = await Promise.race([
      encodeImage(source),
      new Promise<string>(resolve => { timer = setTimeout(() => resolve(""), timeout); }),
    ]);
    return jpeg.startsWith("/9j/") && jpeg.length <= MAX_JPEG ? jpeg : "";
  } catch {
    return "";
  } finally {
    clearTimeout(timer);
  }
}

export async function basketPhotos(review: BasketReview) {
  const deadline = Date.now() + 12_000;
  const options = review.lines.map(line =>
    Array.from(new Set<PhotoSource>([line.image, ...line.imageOptions].filter(Boolean))));
  const images = new Map<PhotoSource, string>();
  let used = 0;
  async function load(sources: PhotoSource[]) {
    const pending = Array.from(new Set(sources.filter(s => !images.has(s))));
    let cursor = 0;
    async function worker() {
      while (cursor < pending.length && Date.now() < deadline && used < 4_000_000) {
        const source = pending[cursor++];
        const jpeg = await timedJpeg(source, Math.min(3000, deadline - Date.now()));
        used += jpeg.length;
        images.set(source, jpeg);
      }
    }
    await Promise.all([worker(), worker()]);
  }
  // Prepare local fallbacks first, even if a supplier photo has priority.
  await load([LOGO, ...options.flat().filter(s => typeof s !== "string")]);
  for (let index = 0; index < 3; index++) {
    const urls = options.flatMap(list => {
      const next = list.find(s => !images.has(s) || !!images.get(s));
      return next && !images.has(next) ? [next] : [];
    });
    if (!urls.length) break;
    await load(urls);
  }
  // Count repeated thumbnails too. Very large lists retain every line, price
  // and option even when the embedded-image budget runs out.
  let remaining = 4_000_000;
  const photos = options.map(list => {
    const jpeg = list.map(s => images.get(s)).find(Boolean) || "";
    if (jpeg.length > remaining) return "";
    remaining -= jpeg.length;
    return jpeg;
  });
  return { logo: images.get(LOGO) || "", photos };
}

export async function shareBasketPdf(r: BasketReview, reference: string) {
  if (!r.lines.length || r.invalidQuantity || r.basket.kind === "short") throw new Error("Invalid basket");
  const { photos, logo } = await basketPhotos(r);
  const html = basketDocument(r, reference, photos, logo);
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
  const file = await Print.printToFileAsync({
    html, width: 595, height: 842,
    // WKWebView can ignore CSS page margins and otherwise prints against the edge.
    margins: { top: 20, right: 20, bottom: 20, left: 20 },
  });
  await Sharing.shareAsync(file.uri, {
    mimeType: "application/pdf", UTI: "com.adobe.pdf", dialogTitle: "ChinaSuuq · " + reference,
  });
}
