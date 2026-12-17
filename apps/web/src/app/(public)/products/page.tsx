import TopPicks from "@/components/landing/TopPicks";

export const metadata = {
  title: "Products",
  description: "Browse products in English and Somali and request a quote for delivery to Somalia.",
  alternates: { canonical: "/products/" },
};

export default function ProductsPage() {
  return <TopPicks fullPage />;
}
