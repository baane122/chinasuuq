import { Smartphone } from "lucide-react";
import { customerLabels } from "@/lib/admin/mobileOrder";

export function CustomerTracking({ status, payment }: { status: string; payment?: string | null }) {
  const { stage, paid } = customerLabels(status, payment);
  return (
    <section className="rounded-xl border border-[var(--admin-border)] bg-[var(--admin-surface-2)] p-3 text-[var(--admin-text)]" aria-label="Customer tracking preview">
      <h3 className="flex items-center gap-2 text-[13px] font-semibold"><Smartphone size={16} className="text-brand-500"/>Customer app</h3>
      {["en", "so"].map((language, i) => (
        <div key={language} lang={language} className="mt-2 flex flex-wrap items-baseline gap-x-2 text-xs">
          <span className="text-[10px] font-bold uppercase text-[var(--admin-text-muted)]">{language}</span>
          <strong className="font-semibold">{stage[i]}</strong>
          {paid && <span className="ms-auto text-[var(--admin-text-muted)]">{i === 0 ? "Payment" : "Lacag bixinta"} · {paid[i]}</span>}
        </div>
      ))}
      <p className="mt-2 text-xs leading-relaxed text-[var(--admin-text-muted)]">After you save, customers can refresh Orders to see the new status.</p>
    </section>
  );
}
