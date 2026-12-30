export function httpsUrl(value) {
  if (typeof value !== 'string' || value.length > 4096 || !/^https:\/\//i.test(value) ||
      /[\s\\<>"'\x00-\x1f\x7f]/.test(value)) return null;
  try {
    const url = new URL(value);
    if (url.port || url.username || url.password || url.hash) return null;
    return url;
  } catch { return null; }
}

export function productUrl(value, domestic, id) {
  const url = httpsUrl(value);
  if (!url) return null;
  const match = domestic
    ? url.hostname === 'detail.1688.com' && /^\/offer\/(\d+)\.html$/.exec(url.pathname)
    : ['www.alibaba.com', 'alibaba.com', 'm.alibaba.com'].includes(url.hostname) &&
      /^\/product-detail\/(?:[\w%-]+_)?(\d+)\.html$/.exec(url.pathname);
  // Keep only the product page. Discard tracking and external redirect parameters.
  return match && match[1] === id ? url.origin + url.pathname : null;
}

export function photo(value) {
  const url = httpsUrl(value);
  return url?.hostname.endsWith('.alicdn.com') ? url.href : null;
}

export const plain = value => typeof value === 'string'
  ? value.replace(/[\x00-\x1f\x7f<>\u202a-\u202e\u2066-\u2069]/g, '').trim().slice(0, 180) || null : null;
export const positive = n => Number.isFinite(n) && n > 0 ? n : null;
