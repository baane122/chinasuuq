import type { Metadata } from "next";
import { siteIcons } from "@/lib/siteIcons";

export const metadata: Metadata = {
  ...siteIcons,
  title: "ChinaSuuq Admin",
  robots: { index: false, follow: false },
};

// Sign-in is standalone. Only the protected layout mounts the staff gates,
// navigation, role subscriptions and data loaders.
export default function AdminLayout({ children }: { children: React.ReactNode }) {
  return <>{children}</>;
}
