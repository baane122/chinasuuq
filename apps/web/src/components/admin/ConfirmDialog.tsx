"use client";

import { useEffect, useId, useRef } from "react";
import { AlertTriangle, Loader2 } from "lucide-react";

interface ConfirmDialogProps {
  open: boolean;
  title: string;
  message: string;
  onCancel: () => void;
  onConfirm: () => void;
  confirmText?: string;
  cancelText?: string;
  loading?: boolean;
  danger?: boolean;
}

export default function ConfirmDialog({
  open,
  title,
  message,
  onCancel,
  onConfirm,
  confirmText = "Delete",
  cancelText = "Cancel",
  loading,
  danger = true,
}: ConfirmDialogProps) {
  const dialog = useRef<HTMLDialogElement>(null);
  const id = useId();
  useEffect(() => {
    const node = dialog.current;
    if (!node || !open) return;
    node.showModal();
    return () => node.close();
  }, [open]);
  if (!open) return null;

  return (
    <dialog ref={dialog} aria-labelledby={id}
      onCancel={(event) => { event.preventDefault(); if (!loading) onCancel(); }}
      onClick={(event) => { if (!loading && event.target === event.currentTarget) onCancel(); }}
      className="m-auto w-[calc(100%-2rem)] max-w-sm rounded-2xl bg-[var(--admin-surface)] text-[var(--admin-text)] shadow-e4 backdrop:bg-black/50 backdrop:backdrop-blur-sm">
      <div className="p-6">
        <div className="flex items-start gap-4">
          <div
            className={`flex h-11 w-11 shrink-0 items-center justify-center rounded-full ${
              danger ? "bg-red-50" : "bg-amber-50"
            }`}
          >
            <AlertTriangle className={`h-5 w-5 ${danger ? "text-red-500" : "text-amber-500"}`} />
          </div>
          <div className="flex-1">
            <h3 id={id} className="text-base font-bold">{title}</h3>
            <p className="mt-1 text-sm text-[var(--admin-text-muted)]">{message}</p>
          </div>
        </div>
        <div className="mt-6 flex flex-wrap justify-end gap-3">
          <button
            type="button"
            onClick={onCancel}
            disabled={loading}
            className="rounded-xl bg-dark-50 px-4 py-2 text-sm font-medium text-dark-600 hover:bg-dark-100 transition-colors disabled:opacity-50"
          >
            {cancelText}
          </button>
          <button
            type="button"
            onClick={onConfirm}
            disabled={loading}
            className={`flex items-center gap-2 rounded-xl px-4 py-2 text-sm font-semibold text-white transition-colors disabled:opacity-50 ${
              danger ? "bg-red-500 hover:bg-red-600" : "bg-brand-500 hover:bg-brand-600"
            }`}
          >
            {loading && <Loader2 className="h-4 w-4 animate-spin" />}
            {confirmText}
          </button>
        </div>
      </div>
    </dialog>
  );
}
