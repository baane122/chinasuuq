import type { Metadata } from "next";

// Shared by the shop and the staff portal. The root's /favicon.ico remains a
// multi-size fallback for older browsers, bookmarks and error pages.
export const siteIcons: Pick<Metadata, "icons" | "manifest"> = {
  manifest: "/manifest.json",
  icons: {
    icon: [
      { url: "/icons/chinasuuq-32.png", sizes: "32x32", type: "image/png" },
      { url: "/icons/chinasuuq-96.png", sizes: "96x96", type: "image/png" },
    ],
    shortcut: "/icons/chinasuuq-32.png",
    apple: { url: "/apple-touch-icon.png", sizes: "180x180", type: "image/png" },
  },
};
