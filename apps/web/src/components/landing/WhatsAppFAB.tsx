'use client';

import { MessageCircle } from "lucide-react";
import { useI18n } from "@/lib/i18n";
import { useSupportLink } from "@/lib/whatsappPublished";

export function WhatsAppFAB() {
  const { locale } = useI18n();
  const supportLink = useSupportLink();
  const label = locale === "so" ? "Nagala hadal WhatsApp" : "Chat on WhatsApp";
  return (
    <a
      href={supportLink}
      target="_blank"
      rel="noopener noreferrer"
      className="fixed bottom-[max(1rem,env(safe-area-inset-bottom))] right-4 z-40 hidden items-center gap-2 md:flex bg-whatsapp hover:bg-[#20BA5C] text-white pl-4 pr-5 py-3.5 rounded-full shadow-lg shadow-whatsapp/25 transition-all duration-200 active:scale-95 group"
      aria-label={label}
    >
      <MessageCircle className="w-5 h-5" />
      <span className="hidden sm:inline text-sm font-semibold">
        {label}
      </span>
    </a>
  );
}
export default WhatsAppFAB;
