import localFont from "next/font/local";
import { siteIcons } from "@/lib/siteIcons";
import { WhatsAppProvider } from "@/lib/whatsappPublished";
import Header from "@/components/landing/Header";
import Footer from "@/components/landing/Footer";
import "./storefront.css";
import "./shopping.css";
import "./unified.css";

const display = localFont({ src: "../fonts/jakarta.woff2", weight: "200 800", variable: "--font-display", display: "swap" });

export const metadata = siteIcons;

export default function PublicLayout({ children }: { children: React.ReactNode }) {
  return (
    <div className={`storefront ${display.variable}`}>
      <WhatsAppProvider>
        <Header />
        <main id="main">{children}</main>
        <Footer />
      </WhatsAppProvider>
    </div>
  );
}
