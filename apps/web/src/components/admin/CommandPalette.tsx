"use client";

/**
 * ⌘K command palette.
 *
 * A real command surface, not a decorative search box: fuzzy match across
 * every admin destination plus a set of quick actions, arrow-key navigation,
 * Enter to run, Esc to dismiss. The old topbar search was a dropdown that
 * only matched page labels and required a mouse.
 *
 * Design notes:
 *  - Mounted once in the admin shell, so the shortcut works on every page.
 *  - List is derived during render (no effect copying results into state).
 *  - Focus is trapped while open and restored to the invoker on close.
 */

import { usePanelFocus } from "./usePanelFocus";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { AnimatePresence, motion } from "framer-motion";
import {
  Search,
  X,
  CornerDownLeft,
  ArrowUp,
  ArrowDown,
  LayoutDashboard,
  PanelsTopLeft,
  Users,
  Package,
  ShoppingBag,
  CreditCard,
  Ship,
  Boxes,
  Settings,
  ClipboardList,
  BadgeDollarSign,
  UserCog,
  BarChart3,
  History,
  ListChecks,
  Megaphone,
  Flame,
  Smartphone,
  ScanSearch,
  MessageCircle,
  Pin,
  Sparkles,
  Plus,
  RefreshCw,
  ExternalLink,
} from "lucide-react";
import type { LucideIcon } from "lucide-react";
import { cn } from "@/lib/utils";

interface Command {
  id: string;
  label: string;
  group: "Pages" | "Actions";
  icon: LucideIcon;
  /** Extra words that should match (synonyms, plural forms). */
  keywords?: string;
  run: () => void;
}

/** Subsequence match: "ordrs" still finds "Orders". Cheap and forgiving. */
function fuzzyScore(query: string, text: string): number {
  const q = query.toLowerCase().trim();
  const t = text.toLowerCase();
  if (!q) return 1;
  if (t.includes(q)) return 1000 - t.indexOf(q);

  let ti = 0;
  let score = 0;
  for (const ch of q) {
    const found = t.indexOf(ch, ti);
    if (found === -1) return 0;
    score += found === ti ? 8 : 2;
    ti = found + 1;
  }
  return score;
}

const PAGE_COMMANDS: { href: string; label: string; icon: LucideIcon; keywords?: string }[] = [
  { href: "/admin", label: "Dashboard", icon: LayoutDashboard, keywords: "home overview mission control" },
  { href: "/admin/mobile", label: "Mobile home", icon: Smartphone, keywords: "banners app android ios campaigns images artwork carousel slides preview publish Somali English" },
  { href: "/admin/market-search", label: "Unified search", icon: ScanSearch, keywords: "marketplaces setup integrations providers 1688 alibaba yiwugo chinagoods keyword photo camera link API.SH Apify credits" },
  { href: "/admin/whatsapp", label: "WhatsApp templates", icon: MessageCircle, keywords: "messages replies customer support Somali English" },
  { href: "/admin/landing", label: "Website studio", icon: PanelsTopLeft, keywords: "landing studio page preview publish content Somali English" },
  { href: "/admin/orders", label: "Orders", icon: ShoppingBag, keywords: "sales purchases" },
  { href: "/admin/customers", label: "Customers", icon: Users, keywords: "buyers people accounts" },
  { href: "/admin/payments", label: "Payments", icon: CreditCard, keywords: "money invoices transfer" },
  { href: "/admin/revenue", label: "Revenue & profit", icon: BadgeDollarSign, keywords: "commission profit finance margin cost fee revenue" },
  { href: "/admin/products/?collection=somalia", label: "Somalia picks", icon: Package, keywords: "sourcing ideas categories collection" },
  { href: "/admin/products/?status=draft", label: "Draft products", icon: Package, keywords: "unpublished catalog" },
  { href: "/admin/products", label: "Products", icon: Package, keywords: "catalog items stock" },
  { href: "/admin/trending/?tab=mobile", label: "Pinned products", icon: Pin, keywords: "mobile screens app preview home browse pins staff picks" },
  { href: "/admin/trending", label: "Trending", icon: Flame, keywords: "shelf pinned popular" },
  { href: "/admin/rates", label: "Exchange Rates", icon: BarChart3, keywords: "fx currency cny usd" },
  { href: "/admin/sourcing", label: "Sourcing", icon: ClipboardList, keywords: "requests buying agents" },
  { href: "/admin/quotes", label: "Quotes", icon: BadgeDollarSign, keywords: "estimates pricing" },
  { href: "/admin/shipments", label: "Shipments", icon: Ship, keywords: "shipping freight delivery" },
  { href: "/admin/warehouse", label: "Warehouse", icon: Boxes, keywords: "stock inventory received" },
  { href: "/admin/activity", label: "Activity log", icon: History },
  { href: "/admin/queue", label: "Work queue", icon: ListChecks, keywords: "operational tasks pending approvals" },
  { href: "/admin/notifications", label: "Notifications", icon: Megaphone, keywords: "alerts broadcast announcements" },
  { href: "/admin/staff", label: "Staff & Roles", icon: UserCog, keywords: "permissions team admins" },
  { href: "/admin/settings", label: "Settings", icon: Settings, keywords: "config preferences" },
  { href: "/admin/ai", label: "AI Copilot", icon: Sparkles, keywords: "assistant ai keys models" },
];

export function CommandPalette({
  open,
  onOpenChange,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const router = useRouter();
  const [query, setQuery] = useState("");
  const [active, setActive] = useState(0);
  const listRef = useRef<HTMLDivElement>(null);

  const close = useCallback(() => {
    onOpenChange(false);
    setQuery("");
    setActive(0);
  }, [onOpenChange]);

  const panelRef = usePanelFocus<HTMLDivElement>(open, close);

  const commands = useMemo<Command[]>(() => {
    const pages: Command[] = PAGE_COMMANDS.map((p) => ({
      id: `page:${p.href}`,
      label: p.label,
      group: "Pages",
      icon: p.icon,
      keywords: p.keywords,
      run: () => {
        router.push(p.href);
        close();
      },
    }));

    const actions: Command[] = [
      {
        id: "action:new-product",
        label: "Add a product",
        group: "Actions",
        icon: Plus,
        keywords: "create new product item",
        run: () => {
          router.push("/admin/products/?action=new");
          close();
        },
      },
      {
        id: "action:new-order",
        label: "Create a new order",
        group: "Actions",
        icon: Plus,
        keywords: "create add new order",
        run: () => {
          router.push("/admin/orders?new=1");
          close();
        },
      },
      {
        id: "action:refresh",
        label: "Refresh this page",
        group: "Actions",
        icon: RefreshCw,
        keywords: "reload sync",
        run: () => {
          close();
          window.location.reload();
        },
      },
      {
        id: "action:public-site",
        label: "Open the website",
        group: "Actions",
        icon: ExternalLink,
        keywords: "website shop front",
        run: () => {
          window.open("/", "_blank", "noopener,noreferrer");
          close();
        },
      },
    ];

    return [...pages, ...actions];
  }, [router, close]);

  /** Ranked, grouped results. Derived during render — never copied to state. */
  const results = useMemo(() => {
    const scored = commands
      .map((c) => ({ c, score: fuzzyScore(query, `${c.label} ${c.keywords ?? ""}`) }))
      .filter((x) => x.score > 0)
      .sort((a, b) => b.score - a.score)
      .map((x) => x.c);

    // Group for display while keeping the global rank order.
    const pages = scored.filter((c) => c.group === "Pages");
    const actions = scored.filter((c) => c.group === "Actions");
    return [...pages, ...actions];
  }, [commands, query]);

  // Keep the highlighted row in view. The index itself is clamped during
  // render (see `activeIndex`) rather than reset in an effect, so a shrinking
  // result set can never leave the highlight out of range for a frame.
  useEffect(() => {
    const el = listRef.current?.querySelector<HTMLElement>(`[data-index="${active}"]`);
    el?.scrollIntoView({ block: "nearest" });
  }, [active, query]);

  let lastGroup: string | null = null;

  // Clamp during render: a query that shrinks the result set must never leave
  // the highlight pointing past the end.
  const activeIndex = results.length === 0 ? 0 : Math.min(active, results.length - 1);

  const onKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === "ArrowDown") {
      e.preventDefault();
      setActive((i) => (results.length === 0 ? 0 : (i + 1) % results.length));
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      setActive((i) => (results.length === 0 ? 0 : (i - 1 + results.length) % results.length));
    } else if (e.key === "Enter") {
      e.preventDefault();
      results[activeIndex]?.run();
    } else if (e.key === "Escape") {
      e.preventDefault();
      close();
    }
  };

  return (
    <AnimatePresence>
      {open && (
        <motion.div
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.15 }}
          className="fixed inset-0 z-[100] flex items-start justify-center bg-dark-950/50 px-4 pt-[12vh] backdrop-blur-sm"
          onClick={close}
          role="presentation"
        >
          <motion.div
            initial={{ opacity: 0, scale: 0.97, y: -8 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.98, y: -4 }}
            transition={{ duration: 0.18, ease: [0.22, 1, 0.36, 1] }}
            className="w-full max-w-xl overflow-hidden rounded-2xl border border-[var(--admin-border)] bg-[var(--admin-surface)] shadow-[var(--shadow-e4)]"
            onClick={(e) => e.stopPropagation()}
            ref={panelRef}
            role="dialog"
            aria-modal="true"
            aria-label="Command palette"
          >
            {/* Input */}
            <div className="flex items-center gap-3 border-b border-[var(--admin-border)] px-4">
              <Search className="h-4 w-4 shrink-0 text-[var(--admin-text-faint)]" />
              <input
                data-panel-autofocus
                role="combobox"
                aria-expanded="true"
                aria-autocomplete="list"
                aria-controls="command-results"
                aria-activedescendant={results.length ? "command-item-" + activeIndex : undefined}
                value={query}
                onChange={(e) => { setQuery(e.target.value); setActive(0); }}
                onKeyDown={onKeyDown}
                placeholder="Search pages and actions…"
                aria-label="Search pages and actions"
                className="h-14 w-full flex-1 bg-transparent text-[14px] text-[var(--admin-text)] outline-none placeholder:text-[var(--admin-text-faint)]"
              />
              <kbd className="hidden shrink-0 rounded border border-[var(--admin-border)] bg-[var(--admin-surface-2)] px-1.5 py-0.5 text-[10px] font-semibold text-[var(--admin-text-faint)] sm:block">
                ESC
              </kbd>
              <button type="button" className="admin-icon-btn sm:hidden" onClick={close} aria-label="Close search">
                <X size={18} aria-hidden />
              </button>
            </div>

            {/* Results */}
            <div ref={listRef} role="listbox" id="command-results" aria-label="Pages and actions" className="max-h-[52dvh] overflow-y-auto p-1.5">
              {results.length === 0 && (
                <p className="px-3 py-8 text-center text-[12.5px] text-[var(--admin-text-faint)]">
                  Nothing matches “{query}”
                </p>
              )}
              {results.map((c, i) => {
                const Icon = c.icon;
                const showGroup = c.group !== lastGroup;
                lastGroup = c.group;
                return (
                  <div key={c.id}>
                    {showGroup && (
                      <p className="px-2.5 pb-1 pt-2 text-[9.5px] font-bold uppercase tracking-[0.14em] text-[var(--admin-text-faint)]">
                        {c.group}
                      </p>
                    )}
                    <button
                      id={"command-item-" + i}
                      role="option"
                      tabIndex={-1}
                      aria-selected={i === activeIndex}
                      data-index={i}
                      onClick={() => c.run()}
                      onMouseMove={() => setActive(i)}
                      className={cn(
                        "flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-left text-[13px] transition-colors",
                        i === activeIndex
                          ? "bg-brand-500 text-dark-950"
                          : "text-[var(--admin-text-muted)] hover:bg-[var(--admin-hover)]"
                      )}
                    >
                      <Icon
                        className={cn(
                          "h-4 w-4 shrink-0",
                          i === activeIndex ? "text-dark-950" : "text-[var(--admin-text-faint)]"
                        )}
                      />
                      <span className="flex-1 truncate font-medium">{c.label}</span>
                      {i === activeIndex && <CornerDownLeft className="h-3.5 w-3.5 shrink-0 opacity-70" />}
                    </button>
                  </div>
                );
              })}
            </div>

            {/* Footer hints */}
            <div className="flex items-center gap-4 border-t border-[var(--admin-border)] bg-[var(--admin-surface-2)] px-4 py-2 text-[10.5px] text-[var(--admin-text-faint)]">
              <span className="flex items-center gap-1">
                <ArrowUp className="h-3 w-3" />
                <ArrowDown className="h-3 w-3" />
                navigate
              </span>
              <span className="flex items-center gap-1">
                <CornerDownLeft className="h-3 w-3" />
                open
              </span>
              <span className="ml-auto">{results.length} result{results.length === 1 ? "" : "s"}</span>
            </div>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
