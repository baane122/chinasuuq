"use client";

import { ClipboardCheck, Wallet, PackageCheck, ArrowUpRight } from "lucide-react";
import Link from "next/link";
import { useI18n } from "@/lib/i18n";

export default function TrustBar() {
  const { locale } = useI18n();
  const so = locale === "so";
  const steps = [
    { icon: Wallet, title: so ? "Lacag ku bixi gudaha" : "Pay locally", href: "/help",
      detail: so ? "EVC Plus, Zaad, Sahal ama bangi" : "EVC Plus, Zaad, Sahal or bank transfer" },
    { icon: ClipboardCheck, title: so ? "Hubinta alaabta" : "Warehouse inspection", href: "/how-it-works",
      detail: so ? "Waxaan hubinnaa alaabta ka hor rarista." : "We check your items before they ship." },
    { icon: PackageCheck, title: so ? "La soco dalabkaaga" : "Track your delivery", href: "/track",
      detail: so ? "Isticmaal lambarka dalabkaaga." : "Follow each step with your order number." },
  ];
  return (
    <section className="border-y border-dark-900/10 bg-white">
      <div className="mx-auto grid max-w-[1280px] divide-y divide-dark-900/10 px-4 py-3 sm:px-6 md:grid-cols-3 md:divide-x md:divide-y-0 md:py-7 lg:px-8">
        {steps.map(({ icon: Icon, title, detail, href }) => (
          <Link key={href} href={href} className="group flex items-center gap-3 py-4 md:px-5 md:py-2 md:first:pl-0 md:last:pr-0">
            <span className="grid size-11 shrink-0 place-items-center rounded-2xl bg-brand-50 text-brand-700"><Icon className="size-5" /></span>
            <div>
              <h2 className="flex items-center gap-1 text-[15px] font-bold group-hover:text-brand-700">{title}<ArrowUpRight className="size-3.5 text-brand-600" /></h2>
              <p className="mt-1 text-[13px] text-dark-500">{detail}</p>
            </div>
          </Link>
        ))}
      </div>
    </section>
  );
}
