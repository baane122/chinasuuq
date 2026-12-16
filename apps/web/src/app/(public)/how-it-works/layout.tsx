import type { Metadata } from "next";

export const metadata: Metadata = {
  title: "How It Works",
  description:
    "Choose your products, pay locally and track delivery to Somalia by air or sea. We buy, inspect and pack your order in China.",
  alternates: { canonical: "/how-it-works/" },
};

export default function HowItWorksLayout({ children }: { children: React.ReactNode }) {
  return children;
}
