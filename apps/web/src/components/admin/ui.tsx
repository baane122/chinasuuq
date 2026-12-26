"use client";

import { usePanelFocus } from "@/components/admin/usePanelFocus";

/**
 * ChinaSuuq Mission Control — shared design system.
 *
 * Every admin page composes these primitives so the whole dashboard feels
 * like one product. Brand colors come from globals.css @theme (Tailwind v4)
 * — never hardcode hex values here.
 *
 * DARK MODE: the console owns a manual toggle (components/admin/ThemeToggle)
 * that sets `.dark` on <html>. Surfaces that must read from the semantic
 * `--admin-*` variables (so they match the .admin-* utility classes) use
 * `bg-[var(--admin-surface)]` etc; tone chips / inline badges carry explicit
 * `dark:` variants. The two systems share one palette in globals.css.
 */

import React from "react";
import { motion, AnimatePresence } from "framer-motion";
import { X, Search, AlertTriangle, RefreshCw } from "lucide-react";
import { cn } from "@/lib/utils";

/* ─── Generated illustrations (TT Image 2.5) ─────────────────────── */
export const EMPTY_IMAGES = {
  orders: "/admin/icons/orders.webp",
  products: "/admin/icons/packaging.webp",
  customers: "/admin/icons/profile.webp",
  shipments: "/admin/icons/delivery.webp",
  sourcing: "/admin/icons/storefront.webp",
  payments: "/admin/icons/payment.webp",
  generic: "/admin/icons/search.webp",
} as const;

export type EmptyImageKey = keyof typeof EMPTY_IMAGES;

/* ─── PageHeader ─────────────────────────────────────────────────── */
export function PageHeader({
  title,
  subtitle,
  actions,
  className,
  eyebrow,
  meta,
}: {
  title: string;
  subtitle?: string;
  actions?: React.ReactNode;
  className?: string;
  /** Small uppercase kicker above the title (e.g. the section name). */
  eyebrow?: string;
  /** Inline status chips rendered next to the subtitle. */
  meta?: React.ReactNode;
}) {
  return (
    <motion.div
      initial={{ opacity: 0, y: -8 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.3, ease: [0.22, 1, 0.36, 1] }}
      className={cn("desk-title mb-6 flex flex-wrap items-end justify-between gap-4", className)}
    >
      <div className="min-w-0">
        {eyebrow && <p className="admin-eyebrow mb-1.5">{eyebrow}</p>}
        <h1 className="text-[26px] font-bold leading-tight tracking-[-0.02em] text-[var(--admin-text)]">
          {title}
        </h1>
        {(subtitle || meta) && (
          <div className="mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-1.5">
            {subtitle && (
              <p className="text-[13px] leading-relaxed text-[var(--admin-text-muted)]">
                {subtitle}
              </p>
            )}
            {meta}
          </div>
        )}
      </div>
      {actions && <div className="flex min-w-0 max-w-full flex-wrap items-center gap-2">{actions}</div>}
    </motion.div>
  );
}

/* ─── Sparkline ────────────────────────────────────────────────────
 * A tiny inline trend line for stat cards. Pure SVG — no chart library, no
 * layout thrash, and it inherits `currentColor` so a card's tone drives it.
 * Renders nothing for fewer than two points (a single dot says nothing).
 */
export function Sparkline({
  values,
  className,
  strokeWidth = 1.75,
  fill = true,
}: {
  values: number[];
  className?: string;
  strokeWidth?: number;
  /** Soft gradient area under the line. */
  fill?: boolean;
}) {
  const gid = React.useId();
  const points = values.filter((v) => Number.isFinite(v));
  if (points.length < 2) return null;

  const w = 100;
  const h = 32;
  const min = Math.min(...points);
  const max = Math.max(...points);
  const span = max - min || 1;
  const step = w / (points.length - 1);

  const coords = points.map((v, i) => {
    const x = i * step;
    // 2px inset top/bottom so the stroke is never clipped by the viewBox.
    const y = h - 2 - ((v - min) / span) * (h - 4);
    return `${x.toFixed(2)},${y.toFixed(2)}`;
  });

  const line = `M${coords.join("L")}`;
  const area = `${line}L${w},${h}L0,${h}Z`;


  return (
    <svg
      viewBox={`0 0 ${w} ${h}`}
      preserveAspectRatio="none"
      className={cn("h-8 w-full overflow-visible", className)}
      aria-hidden="true"
    >
      {fill && (
        <>
          <defs>
            <linearGradient id={gid} x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor="currentColor" stopOpacity="0.22" />
              <stop offset="100%" stopColor="currentColor" stopOpacity="0" />
            </linearGradient>
          </defs>
          <path d={area} fill={`url(#${gid})`} />
        </>
      )}
      <path
        d={line}
        fill="none"
        stroke="currentColor"
        strokeWidth={strokeWidth}
        strokeLinecap="round"
        strokeLinejoin="round"
        vectorEffect="non-scaling-stroke"
      />
    </svg>
  );
}

/* ─── StatCard ───────────────────────────────────────────────────── */
const TONES: Record<string, { chip: string; text: string; glow: string }> = {
  brand: {
    chip: "bg-brand-50 text-brand-600 dark:bg-brand-500/15 dark:text-brand-300",
    text: "text-brand-600 dark:text-brand-300",
    glow: "from-brand-500/12",
  },
  success: {
    chip: "bg-emerald-50 text-emerald-600 dark:bg-emerald-500/15 dark:text-emerald-400",
    text: "text-emerald-600 dark:text-emerald-400",
    glow: "from-emerald-500/12",
  },
  info: {
    chip: "bg-sky-50 text-sky-600 dark:bg-sky-500/15 dark:text-sky-400",
    text: "text-sky-600 dark:text-sky-400",
    glow: "from-sky-500/12",
  },
  warning: {
    chip: "bg-amber-50 text-amber-600 dark:bg-amber-500/15 dark:text-amber-400",
    text: "text-amber-600 dark:text-amber-400",
    glow: "from-amber-500/12",
  },
  error: {
    chip: "bg-rose-50 text-rose-600 dark:bg-rose-500/15 dark:text-rose-400",
    text: "text-rose-600 dark:text-rose-400",
    glow: "from-rose-500/12",
  },
  violet: {
    chip: "bg-violet-50 text-violet-600 dark:bg-violet-500/15 dark:text-violet-400",
    text: "text-violet-600 dark:text-violet-400",
    glow: "from-violet-500/12",
  },
};

export function StatCard({
  label,
  value,
  delta,
  deltaLabel,
  icon: Icon,
  tone = "brand",
  delay = 0,
  className,
  spark,
  hint,
}: {
  label: string;
  value: string | number;
  /** Percent. undefined hides the row; null means the server computed the
   *  metric but has no previous period to compare against. */
  delta?: number | null;
  deltaLabel?: string;
  icon?: React.ComponentType<{ className?: string }>;
  tone?: keyof typeof TONES;
  delay?: number;
  className?: string;
  /** Recent series for the inline trend line. Omit to hide it. */
  spark?: number[];
  /** Native tooltip explaining how the number is computed. */
  hint?: string;
}) {
  const t = TONES[tone] ?? TONES.brand;
  return (
    <motion.div
      initial={{ opacity: 0, y: 14 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ delay: delay * 0.04, duration: 0.4, ease: [0.22, 1, 0.36, 1] }}
      data-tone={tone}
      title={hint}
      className={cn(
        "admin-card admin-stat group relative min-w-0 overflow-hidden p-4 sm:p-5",
        className
      )}
    >
      {/* Tone wash in the top-right corner — reads as a highlight, not a band. */}
      <div
        className={cn(
          "pointer-events-none absolute -right-8 -top-8 h-24 w-24 rounded-full bg-gradient-to-br to-transparent opacity-0 transition-opacity duration-300 group-hover:opacity-100",
          t.glow
        )}
      />

      <div className="relative flex items-start justify-between gap-3">
        <div className="min-w-0 flex-1">
          <p className="truncate text-[10.5px] font-semibold uppercase tracking-[0.1em] text-[var(--admin-text-faint)]">
            {label}
          </p>
          <p className="admin-num mt-2 truncate text-[27px] font-bold leading-none text-[var(--admin-text)]">
            {value}
          </p>

          {delta === null && (
            <div className="mt-2.5 flex items-center gap-1.5">
              {/* A computed metric with no comparable previous period renders as
                  an em dash. Showing 0% here would read as "flat", and showing
                  nothing reads as "not implemented" — neither is the truth. */}
              <span className="inline-flex items-center rounded-md bg-[var(--admin-surface-2)] px-1.5 py-0.5 text-[11px] font-bold text-[var(--admin-text-faint)]">
                —
              </span>
              <span className="truncate text-[11px] text-[var(--admin-text-faint)]">
                {deltaLabel ?? "no prior period"}
              </span>
            </div>
          )}
          {delta !== undefined && delta !== null && (
            <div className="mt-2.5 flex items-center gap-1.5">
              <span
                className={cn(
                  "admin-num inline-flex items-center gap-0.5 rounded-md px-1.5 py-0.5 text-[11px] font-bold",
                  delta >= 0
                    ? "bg-emerald-50 text-emerald-600 dark:bg-emerald-500/15 dark:text-emerald-400"
                    : "bg-rose-50 text-rose-600 dark:bg-rose-500/15 dark:text-rose-400"
                )}
              >
                <span aria-hidden>{delta >= 0 ? "▲" : "▼"}</span>
                {Math.abs(delta)}%
              </span>
              {deltaLabel && (
                <span className="truncate text-[11px] text-[var(--admin-text-faint)]">
                  {deltaLabel}
                </span>
              )}
            </div>
          )}
        </div>

        {Icon && (
          <div
            className={cn(
              "flex h-10 w-10 shrink-0 items-center justify-center rounded-xl transition-transform duration-300 group-hover:scale-105",
              t.chip
            )}
          >
            <Icon className="h-[18px] w-[18px]" />
          </div>
        )}
      </div>

      {spark && spark.length > 1 && (
        <div className={cn("relative mt-3 -mb-1", t.text)}>
          <Sparkline values={spark} />
        </div>
      )}
    </motion.div>
  );
}

/* ─── SectionCard ────────────────────────────────────────────────── */
export function SectionCard({
  title,
  subtitle,
  actions,
  children,
  className,
  bodyClassName,
  dense,
}: {
  title?: string;
  subtitle?: string;
  actions?: React.ReactNode;
  children: React.ReactNode;
  className?: string;
  bodyClassName?: string;
  /** Remove body padding (tables and full-bleed lists). */
  dense?: boolean;
}) {
  return (
    <div className={cn("admin-card desk-section overflow-hidden", className)}>
      {(title || actions) && (
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[var(--admin-border)] px-5 py-3.5">
          <div className="min-w-0">
            {title && (
              <h2 className="text-[14px] font-bold tracking-[-0.01em] text-[var(--admin-text)]">
                {title}
              </h2>
            )}
            {subtitle && (
              <p className="mt-0.5 text-[12px] leading-relaxed text-[var(--admin-text-muted)]">
                {subtitle}
              </p>
            )}
          </div>
          {actions && <div className="flex max-w-full flex-wrap items-center gap-1.5">{actions}</div>}
        </div>
      )}
      <div className={cn(dense ? "" : "p-5", bodyClassName)}>{children}</div>
    </div>
  );
}

/* ─── SearchInput ────────────────────────────────────────────────── */
export function SearchInput({
  value,
  onChange,
  placeholder = "Search…",
  className,
}: {
  value: string;
  onChange: (v: string) => void;
  placeholder?: string;
  className?: string;
}) {
  return (
    <div className={cn("desk-search min-w-0 relative", className)}>
      <Search className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-[var(--admin-text-faint)]" />
      <input
        value={value}
        onChange={(e) => onChange(e.target.value)}
        enterKeyHint="search"
        aria-label={placeholder}
        placeholder={placeholder}
        className="admin-input pl-10 pr-10"
      />
      {value && (
        <button
          type="button" onClick={event => {
            event.currentTarget.parentElement?.querySelector("input")?.focus();
            onChange("");
          }}
          className="absolute right-2.5 top-1/2 -translate-y-1/2 rounded-full p-1 text-[var(--admin-text-faint)] transition-colors hover:bg-[var(--admin-hover)] hover:text-[var(--admin-text)]"
          aria-label="Clear search"
        >
          <X className="h-3.5 w-3.5" />
        </button>
      )}
    </div>
  );
}

/* ─── FilterChips ────────────────────────────────────────────────── */
export function FilterChips<T extends string>({
  options,
  value,
  onChange,
  className,
}: {
  options: { value: T; label: string; count?: number }[];
  value: T;
  onChange: (v: T) => void;
  className?: string;
}) {
  return (
    <div className={cn("desk-filters flex flex-wrap items-center gap-1.5", className)}>
      {options.map((opt) => {
        const active = opt.value === value;
        return (
          <button
            key={opt.value}
            onClick={() => onChange(opt.value)}
            aria-pressed={active}
            className={cn(
              "inline-flex items-center gap-1.5 rounded-full border px-3 py-1.5 text-[12px] font-semibold transition-all active:scale-[0.97]",
              active
                ? "border-brand-500 bg-brand-500 text-white shadow-sm shadow-brand-500/25"
                : "border-[var(--admin-border)] bg-[var(--admin-surface)] text-[var(--admin-text-muted)] hover:border-[var(--admin-border-strong)] hover:text-[var(--admin-text)]"
            )}
          >
            {opt.label}
            {opt.count !== undefined && opt.count > 0 && (
              <span
                className={cn(
                  "admin-num rounded-full px-1.5 py-px text-[10px] font-bold",
                  active
                    ? "bg-white/25 text-white"
                    : "bg-[var(--admin-surface-2)] text-[var(--admin-text-faint)]"
                )}
              >
                {opt.count}
              </span>
            )}
          </button>
        );
      })}
    </div>
  );
}

/* ─── EmptyState ─────────────────────────────────────────────────── */
export function EmptyState({
  image = EMPTY_IMAGES.generic,
  title,
  subtitle,
  action,
  compact,
}: {
  image?: string;
  title: string;
  subtitle?: string;
  action?: React.ReactNode;
  compact?: boolean;
}) {
  return (
    <div className={cn("flex flex-col items-center px-6 text-center", compact ? "py-8" : "py-14")}>
      <img
        src={image}
        alt=""
        width={compact ? 66 : 94}
        height={compact ? 66 : 94}
        className="desk-illustration select-none object-contain"
        draggable={false}
      />
      <h3 className="mt-4 text-[14px] font-bold text-[var(--admin-text)]">{title}</h3>
      {subtitle && (
        <p className="mt-1 max-w-sm text-[13px] leading-relaxed text-[var(--admin-text-muted)]">
          {subtitle}
        </p>
      )}
      {action && <div className="mt-5">{action}</div>}
    </div>
  );
}

/* ─── ErrorState ─────────────────────────────────────────────────── */
export function ErrorState({ message, onRetry }: { message?: string; onRetry?: () => void }) {
  return (
    <div role="alert" className="flex flex-col items-center px-6 py-12 text-center">
      <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-rose-50 text-rose-500 ring-1 ring-inset ring-rose-500/15 dark:bg-rose-500/15 dark:text-rose-400">
        <AlertTriangle className="h-6 w-6" />
      </div>
      <h3 className="mt-4 text-[14px] font-bold text-[var(--admin-text)]">Something went wrong</h3>
      <p className="mt-1 max-w-sm text-[13px] leading-relaxed text-[var(--admin-text-muted)]">
        {message || "We couldn't load this data. Check your connection and try again."}
      </p>
      {onRetry && (
        <button onClick={onRetry} className="admin-btn-outline mt-5">
          <RefreshCw className="h-4 w-4" /> Retry
        </button>
      )}
    </div>
  );
}

/* ─── Skeletons ──────────────────────────────────────────────────── */
export function SkeletonBlock({ className }: { className?: string }) {
  return <div className={cn("skeleton", className)} />;
}

export function SkeletonTable({ rows = 6, cols = 5 }: { rows?: number; cols?: number }) {
  return (
    <div className="divide-y divide-[var(--admin-border)]">
      {Array.from({ length: rows }).map((_, r) => (
        <div key={r} className="flex items-center gap-4 px-5 py-4">
          {Array.from({ length: cols }).map((_, c) => (
            <SkeletonBlock
              key={c}
              className={cn("h-4", c === 0 ? "w-1/4" : c === cols - 1 ? "ml-auto w-16" : "w-1/5")}
            />
          ))}
        </div>
      ))}
    </div>
  );
}

/* ─── TableShell ───────────────────────────────────────────────────
 * Wraps a page's table area with loading / error / empty handling.
 * children render only when isLoading=false, error=null, hasData=true.
 */
export function TableShell({
  isLoading,
  error,
  hasData,
  filtered = true,
  emptyImage,
  emptyTitle,
  emptySubtitle,
  emptyAction,
  errorRetry,
  children,
}: {
  isLoading?: boolean;
  error?: string | null;
  hasData: boolean;
  /** false → show the big illustration; true → show a compact "no matches" hint */
  filtered?: boolean;
  emptyImage?: string;
  emptyTitle: string;
  emptySubtitle?: string;
  emptyAction?: React.ReactNode;
  errorRetry?: () => void;
  children: React.ReactNode;
}) {
  if (isLoading) {
    return (
      <div className="admin-card">
        <SkeletonTable />
      </div>
    );
  }
  if (error) {
    return (
      <div className="admin-card">
        <ErrorState message={error} onRetry={errorRetry} />
      </div>
    );
  }
  if (!hasData) {
    return (
      <div className="admin-card">
        <EmptyState
          image={filtered ? EMPTY_IMAGES.generic : emptyImage}
          compact={filtered}
          title={filtered ? "No results match your filters" : emptyTitle}
          subtitle={filtered ? "Try clearing the search or choosing a different filter." : emptySubtitle}
          action={filtered ? undefined : emptyAction}
        />
      </div>
    );
  }
  return <>{children}</>;
}

/* ─── SidePanel (form drawer) ────────────────────────────────────── */
export function SidePanel({
  open,
  onClose,
  title,
  subtitle,
  footer,
  children,
  width = "max-w-lg",
}: {
  open: boolean;
  onClose: () => void;
  title: string;
  subtitle?: string;
  footer?: React.ReactNode;
  children: React.ReactNode;
  width?: string;
}) {
  const panelRef = usePanelFocus<HTMLElement>(open, onClose);
  return (
    <AnimatePresence>
      {open && (
        <>
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="fixed inset-0 z-50 bg-dark-950/40 backdrop-blur-[2px]"
            onClick={onClose}
          />
          <motion.aside ref={panelRef}
            initial={{ x: "100%" }}
            animate={{ x: 0 }}
            exit={{ x: "100%" }}
            transition={{ type: "spring", damping: 30, stiffness: 300 }}
            className={cn(
              "fixed inset-y-0 right-0 z-50 flex w-full flex-col border-l border-[var(--admin-border)] bg-[var(--admin-canvas)] shadow-[var(--shadow-e4)]",
              width
            )}
            role="dialog"
            aria-label={title}
            aria-modal="true"
          >
            {/* Header */}
            <div className="flex items-start justify-between border-b border-[var(--admin-border)] bg-[var(--admin-surface)] px-6 py-4">
              <div className="min-w-0">
                <h2 className="truncate text-[17px] font-bold tracking-[-0.02em] text-[var(--admin-text)]">{title}</h2>
                {subtitle && <p className="mt-0.5 text-[12px] text-[var(--admin-text-muted)]">{subtitle}</p>}
              </div>
              <button
                onClick={onClose}
                className="admin-icon-btn -mr-1.5 shrink-0"
                aria-label="Close panel"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            {/* Body */}
            <div className="panel-body flex-1 overflow-y-auto overscroll-contain px-6 py-5">{children}</div>

            {/* Footer */}
            {footer && (
              <div className="panel-foot border-t border-[var(--admin-border)] bg-[var(--admin-surface)] px-6 py-4">
                {footer}
              </div>
            )}
          </motion.aside>
        </>
      )}
    </AnimatePresence>
  );
}

/* ─── Field (label + input wrapper for forms) ────────────────────── */
export function Field({
  label,
  children,
  hint,
  required,
}: {
  label: string;
  children: React.ReactNode;
  hint?: string;
  required?: boolean;
}) {
  const uid = React.useId();
  const input = React.isValidElement<React.HTMLAttributes<HTMLElement>>(children)
    && typeof children.type === "string" && ["input", "select", "textarea"].includes(children.type)
    ? children : null;
  const id = input?.props.id ?? uid;
  const hintId = hint ? `${uid}-hint` : undefined;
  return (
    <div className="mb-4">
      <label htmlFor={input ? id : undefined} className="admin-label">
        {label}
        {required && <span className="ml-0.5 text-brand-500">*</span>}
      </label>
      {input ? React.cloneElement(input, {
        id,
        "aria-required": required || input.props["aria-required"],
        "aria-describedby": [input.props["aria-describedby"], hintId].filter(Boolean).join(" ") || undefined,
      }) : children}
      {hint && <p id={hintId} className="mt-1 text-[11px] leading-relaxed text-[var(--admin-text-faint)]">{hint}</p>}
    </div>
  );
}

/* ─── LivePill ─────────────────────────────────────────────────────
 * Realtime connection state in one glance. A pulsing dot only while
 * connected — a static green dot over a dead socket is the classic lie.
 */
export function LivePill({
  connected,
  label,
  className,
}: {
  connected: boolean;
  label?: string;
  className?: string;
}) {
  return (
    <span
      title={
        connected
          ? "Realtime updates are streaming from the database"
          : "Realtime is offline — screens refresh on demand"
      }
      className={cn(
        "inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-[10.5px] font-bold uppercase tracking-[0.08em] transition-colors",
        connected
          ? "border-emerald-500/25 bg-emerald-500/10 text-emerald-600 dark:text-emerald-400"
          : "border-[var(--admin-border)] bg-[var(--admin-surface-2)] text-[var(--admin-text-faint)]",
        className
      )}
    >
      <span className="relative flex h-1.5 w-1.5">
        {connected && (
          <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-emerald-500 opacity-70" />
        )}
        <span
          className={cn(
            "relative inline-flex h-1.5 w-1.5 rounded-full",
            connected ? "bg-emerald-500" : "bg-[var(--admin-text-faint)]"
          )}
        />
      </span>
      {label ?? (connected ? "Live" : "Manual sync")}
    </span>
  );
}

/* ─── KeyValue ─────────────────────────────────────────────────────
 * Label/value rows for detail panels. Values carry tabular numerals so
 * money columns line up across rows.
 */
export function KeyValue({
  rows,
  className,
}: {
  rows: { label: string; value: React.ReactNode; mono?: boolean }[];
  className?: string;
}) {
  return (
    <dl className={cn("divide-y divide-[var(--admin-border)]", className)}>
      {rows.map((row) => (
        <div key={row.label} className="flex items-start justify-between gap-4 py-2.5">
          <dt className="text-[12px] font-medium text-[var(--admin-text-muted)]">{row.label}</dt>
          <dd
            className={cn(
              "text-right text-[12.5px] font-semibold text-[var(--admin-text)]",
              row.mono && "admin-num"
            )}
          >
            {row.value}
          </dd>
        </div>
      ))}
    </dl>
  );
}

/* ─── PageGrid (responsive stat grid) ────────────────────────────── */
export function PageGrid({ children, className }: { children: React.ReactNode; className?: string }) {
  return (
    <div className={cn("admin-metrics mb-6 grid grid-cols-2 gap-3 sm:gap-4 lg:grid-cols-4", className)}>
      {children}
    </div>
  );
}

/* ─── PermissionNotice ─────────────────────────────────────────────
 * Inline, honest banner shown where a destructive section is gated off by the
 * RBAC model (lib/admin/permissions.ts). Explains why the controls are hidden
 * and what role would unlock them — never a silent blank space.
 */
export function PermissionNotice({
  required,
  className,
}: {
  required: string;
  className?: string;
}) {
  return (
    <div
      className={cn(
        "flex items-start gap-3 rounded-xl border border-amber-300/60 bg-amber-50 px-4 py-3 text-sm text-amber-800 dark:border-amber-500/30 dark:bg-amber-500/10 dark:text-amber-300",
        className
      )}
    >
      <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
      <div>
        <p className="font-semibold">Restricted</p>
        <p className="mt-0.5 text-[13px] leading-relaxed">
          Your role can’t use this section. Ask a super admin to grant the{" "}
          <span className="font-semibold">{required}</span> permission.
        </p>
      </div>
    </div>
  );
}
