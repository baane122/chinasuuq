import { siteIcons } from "@/lib/siteIcons";
import Header from "@/components/landing/Header";
import Footer from "@/components/landing/Footer";
import "./storefront.css";
import "./shopping.css";

export const metadata = siteIcons;

export default function PublicLayout({ children }: { children: React.ReactNode }) {
  return (
    <div className="storefront">
      <Header />
      <main id="main">{children}</main>
      <Footer />
    </div>
  );
}
