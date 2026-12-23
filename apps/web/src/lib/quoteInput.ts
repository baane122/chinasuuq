const domains: Record<string, string> = {
  "alibaba.com": "alibaba", "1688.com": "1688", "taobao.com": "taobao", "tmall.com": "taobao",
  "yiwugo.com": "yiwugo", "chinagoods.com": "chinagoods", "huolangjun666.com": "dollarstore",
};

export function detectMarketplace(input: string): string | null {
  try {
    const host = new URL(/^https?:\/\//i.test(input) ? input : `https://${input}`).hostname;
    for (const [domain, marketplace] of Object.entries(domains)) {
      if (host === domain || host.endsWith(`.${domain}`)) return marketplace;
    }
  } catch {
    return null;
  }
  return null;
}

/** Marketplace share text often includes a link surrounded by product copy. */
export function quoteInput(input: string) {
  const text = input.trim();
  const match = text.match(/https?:\/\/[^\s<>"，。】]+/i);
  if (!match && !(/^[^\s/:]+(?:\/|$)/.test(text) && detectMarketplace(text))) {
    return { url: "", description: text };
  }
  const candidate = match?.[0] ?? `https://${text}`;
  try {
    const url = new URL(candidate);
    if (url.username || url.password) return { url: "", description: text };
    return { url: url.href, description: match ? text.replace(match[0], "").trim() : "" };
  } catch {
    return { url: "", description: text };
  }
}
