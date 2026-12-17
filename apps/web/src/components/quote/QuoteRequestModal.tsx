"use client";

import { useEffect, useRef } from "react";
import { X } from "lucide-react";
import { useI18n } from "@/lib/i18n";
import QuoteForm from "./QuoteForm";

interface Props {
  open: boolean;
  onClose: () => void;
  defaultUrl?: string;
  defaultMarketplace?: string;
  defaultDescription?: string;
}

export default function QuoteRequestModal({ open, onClose, ...defaults }: Props) {
  const ref = useRef<HTMLDialogElement>(null);
  const { t, locale } = useI18n();

  useEffect(() => {
    const dialog = ref.current;
    if (!open || !dialog) return;
    const previous = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    dialog.showModal();
    return () => {
      dialog.close();
      document.body.style.overflow = previous;
    };
  }, [open]);

  return (
    <dialog ref={ref} aria-labelledby="quote-heading" onCancel={onClose}
      onClick={(event) => { if (event.target === event.currentTarget) onClose(); }}
      className="fixed inset-0 m-auto max-h-[92dvh] w-[min(94vw,42rem)] max-w-none overscroll-contain rounded-3xl bg-white shadow-e4 backdrop:bg-dark-950/60 backdrop:backdrop-blur-sm">
      {open && (
        <div>
          <div className="sticky top-0 z-20 flex items-center justify-between border-b border-dark-900/10 bg-white px-5 py-2">
            <h2 id="quote-heading" className="text-lg font-bold">{t("quote.title")}</h2>
            <button type="button" onClick={onClose} aria-label={locale === "so" ? "Xir" : "Close"}
              className="grid size-11 place-items-center rounded-full text-dark-700 hover:bg-warm-100">
              <X className="size-5" />
            </button>
          </div>
          <QuoteForm {...defaults} />
        </div>
      )}
    </dialog>
  );
}
