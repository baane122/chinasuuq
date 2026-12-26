"use client";

import Link from "next/link";
import Image from "next/image";
import { Home, Truck } from "lucide-react";
import { useI18n } from "@/lib/i18n";

export default function NotFound() {
  const so = useI18n().locale === "so";
  return (
    <main className="flex min-h-svh flex-col items-center justify-center bg-warm-50 px-5 text-center">
      <Image src="/images/market/parcel.webp" width={126} height={126} className="-rotate-6 drop-shadow-lg" alt="" />
      <p className="mt-6 text-sm font-semibold tracking-wider text-brand-700">404</p>
      <h1 className="mt-2 text-3xl font-bold tracking-tight text-dark-900 sm:text-4xl">
        {so ? "Boggan lama helin" : "We couldn’t find this page"}
      </h1>
      <p className="mt-3 max-w-md text-base text-dark-600">
        {so ? "Ku noqo bogga hore ama la soco dalabkaaga." : "Go back to ChinaSuuq or look up your shipment."}
      </p>
      <div className="mt-8 flex flex-col gap-3 sm:flex-row">
        <Link href="/" className="inline-flex items-center justify-center gap-2 rounded-full border border-brand-500 bg-linear-to-b from-brand-400 to-brand-500 px-6 py-3.5 font-semibold text-dark-900 shadow-md transition active:scale-[.97]">
          <Home size={19} />{so ? "Bogga hore" : "Back to home"}
        </Link>
        <Link href="/track/" className="inline-flex items-center justify-center gap-2 rounded-full border border-dark-200 bg-white px-6 py-3.5 font-semibold text-dark-800 shadow-sm transition active:scale-[.97]">
          <Truck size={19} />{so ? "La soco dalabka" : "Track an order"}
        </Link>
      </div>
    </main>
  );
}
