// Public product photos only. Never recursively walk a supplier response:
// it may also contain a seller avatar, recommendations or a photo-search input.
export const productImageFields = [
  "imageUrl", "image", "mainImageUrl", "mainImage", "productImage", "coverImage",
  "images", "imageUrls", "mainImages", "mainImageUrls", "productImages", "productImageUrls",
  "imageList", "gallery", "galleryImages", "galleryImageUrls", "photos", "pictureList",
  "image_url", "image_urls", "main_image", "main_images", "product_images",
  "picUrl", "picUrls", "imgUrl", "imgList", "thumbnailUrl", "thumbnail",
];

const photoKeys = [
  "originalUrl", "original", "fullUrl", "largeUrl", "bigImageUrl", "imageUrl", "image_url",
  "url", "src", "image", "imgUrl", "picUrl", "fullPath",
];
const imagePath = /\.(?:jpg|jpeg|png|webp|avif|gif)$/i;
// A catalogue thumbnail and the matching original often differ only by
// an Alibaba CDN transformation. Never manufacture the unsuffixed URL.
const resize = /(\.(?:jpg|jpeg|png|webp))_(?:(\d{1,5})x(\d{1,5})[a-z\d]*|sum|b|m|s)?\.(?:jpg|jpeg|png|webp)(?:_\.webp)?$/i;

function photo(value, domains) {
  if (typeof value !== "string" || !value || value.length > 2048 ||
      /[\s\\\x00-\x1f\x7f]/.test(value)) return null;
  // Check the authority before new URL() can normalize an explicit port.
  if (!/^(?:https:)?\/\/(?:[a-z0-9](?:[a-z0-9-]*[a-z0-9])?\.)+[a-z]+\//i.test(value)) return null;
  try {
    const url = new URL(value.startsWith("//") ? "https:" + value : value);
    if (!domains.some(domain => url.hostname.endsWith(domain))) return null;
    const path = url.pathname;
    if (!imagePath.test(path) ||
        /%(?:00|0a|0d|2f|5c|3f|23)|(?:^|[\/_.-])(?:avatar|logo|tracking|pixel|qr[-_]?code)(?:[\/_.-]|$)/i.test(path)) return null;
    const src = url.origin + path; // Drop all query parameters and fragments.
    if (src.length > 2048) return null;
    let key = url.hostname + path;
    let quality = Infinity;
    if (url.hostname.endsWith(".alicdn.com")) {
      key = key.replace(/^s\.alicdn\.com\/@(sc\d+)\//i, "$1.alicdn.com/");
      const size = key.match(resize);
      if (size) {
        key = key.replace(resize, "$1");
        quality = size[2] ? Number(size[2]) * Number(size[3]) : 0;
      }
    }
    return { src, key, quality };
  } catch {
    return null;
  }
}

export function productImages(market, row) {
  const domains = market === "chinagoods" ? [".chinagoods.com"]
    : market === "alibaba" || market === "1688" ? [".alicdn.com"]
    : market === "yiwugo" ? [".yiwugo.com", ".yiwugou.com"] : [];
  if (!domains.length || !row || typeof row !== "object") return [];
  const found = new Map();
  let thumbnail;
  const productId = row.productId ?? row.offerId ?? row.product_id ?? row.offer_id;
  const validId = id => typeof id === "string" || Number.isSafeInteger(id);
  const belongs = part => productId == null || (validId(productId) &&
    [part.productId, part.offerId, part.product_id, part.offer_id].every(id =>
      id == null || (validId(id) && String(id) === String(productId))));
  function add(value, fallback) {
    const candidate = photo(value, domains);
    if (!candidate) return false;
    if (fallback) {
      thumbnail ??= candidate.src;
      return true;
    }
    const previous = found.get(candidate.key);
    if (previous ? previous.quality < candidate.quality : found.size < 12) {
      found.set(candidate.key, candidate);
    }
    return true;
  }
  for (const part of [row, row.details, row.detail, row.productInfo]) {
    if (!part || typeof part !== "object" || !belongs(part)) continue;
    for (const field of productImageFields) {
      const value = part[field];
      if (!value) continue;
      const fallback = field === "thumbnail" || field === "thumbnailUrl";
      const entries = Array.isArray(value) ? value.slice(0, 48) : [value];
      for (const entry of entries) {
        if (typeof entry === "string") add(entry, fallback);
        else if (entry && typeof entry === "object" && belongs(entry) &&
            !/video|logo|avatar|seller|supplier|shop|recommend|banner/i.test(
              [entry.type, entry.mediaType, entry.role].filter(s => typeof s === "string").join(" "))) {
          // Resolution variants of an individual gallery entry count as one view.
          for (const key of photoKeys) if (entry[key] && add(entry[key], fallback)) break;
        }
      }
    }
  }
  if (!found.size && thumbnail) return [thumbnail];
  // Bound each gallery so three listings still fit the public result cache.
  const images = [];
  let bytes = 0;
  for (const { src } of found.values()) {
    if (bytes + src.length > 5500) continue;
    images.push(src);
    bytes += src.length;
  }
  return images;
}
