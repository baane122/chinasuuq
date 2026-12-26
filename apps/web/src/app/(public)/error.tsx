"use client";

import Link from "next/link";
import { CloudOff, RotateCw } from "lucide-react";
import { useI18n } from "@/lib/i18n";

export default function PublicError({ reset }: { error: Error & { digest?: string }; reset: () => void }) {
  const so = useI18n().locale === "so";
  return (
    <section role="alert" className="sf-wrap sf-section flex min-h-[60vh] flex-col items-center justify-center text-center">
      <CloudOff size={44} className="mb-6 text-brand-500" />
      <h1 className="sf-title">{so ? "Boggan ma furmin" : "This page couldn’t load"}<em>.</em></h1>
      <p className="sf-body">{so ? "Mar kale isku day ama ku noqo bogga hore." : "Try again or return to the home page."}</p>
      <div className="sf-actions mt-6 justify-center">
        <button onClick={reset} className="sf-btn sf-orange"><RotateCw />{so ? "Isku day mar kale" : "Try again"}</button>
        <Link href="/" className="sf-btn sf-outline">{so ? "Bogga hore" : "Go home"}</Link>
      </div>
    </section>
  );
}
