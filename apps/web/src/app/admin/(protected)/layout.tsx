"use client";

import "./workspace.css";

import { useEffect, useState, useRef } from "react";
import { useLoaderEffect } from "@/lib/useLoaderEffect";
import { usePathname, useRouter } from "next/navigation";
import type { RealtimeChannel } from "@supabase/supabase-js";
import type { LucideIcon } from "lucide-react";
import { invalidatePermissions } from "@/lib/admin/permissions";
import { supabase } from "@/lib/supabase";
import { hasAdminFallbackSession, isDevBuild } from "@/lib/adminSession";
import { isStaffRole, isNetworkError } from "@/lib/roles";
import { bumpLive, setLiveConnected, useLiveConnected, useLiveVersion } from "@/lib/admin/live-store";
import Link from "next/link";
import {
  Loader2,
  LayoutDashboard,
  Users,
  Package,
  ShoppingBag,
  CreditCard,
  Ship,
  Boxes,
  Settings,
  Globe,
  ClipboardList,
  BadgeDollarSign,
  UserCog,
  BarChart3,
  LogOut,
  Menu,
  X,
  Bell,
  ChevronLeft,
  Search,
  ChevronRight,
  Circle,
  Sparkles,
  History,
  ListChecks,
  Megaphone,
  Flame,
} from "lucide-react";
import { cn } from "@/lib/utils";
import { ToastProvider } from "@/components/admin/Toast";
import { ThemeToggle } from "@/components/admin/ThemeToggle";
import { LivePill } from "@/components/admin/ui";
import { CommandPalette } from "@/components/admin/CommandPalette";

/* ─── Navigation items with badge counts ────────────────────────── */
interface NavItem {
  href: string;
  label: string;
  icon: LucideIcon;
  match?: string[];
  badge: number | null;
}

const NAV_ITEMS_BASE: Omit<NavItem, "badge">[] = [
  { href: "/admin", label: "Dashboard", icon: LayoutDashboard, match: ["/admin"] },
  { href: "/admin/customers", label: "Customers", icon: Users },
  { href: "/admin/products", label: "Products", icon: Package },
  { href: "/admin/trending", label: "Trending", icon: Flame },
  { href: "/admin/orders", label: "Orders", icon: ShoppingBag },
  { href: "/admin/marketplaces", label: "Marketplaces", icon: Globe },
  { href: "/admin/payments", label: "Payments", icon: CreditCard },
  { href: "/admin/rates", label: "Exchange Rates", icon: BarChart3 },
  { href: "/admin/sourcing", label: "Sourcing", icon: ClipboardList },
  { href: "/admin/quotes", label: "Quotes", icon: BadgeDollarSign },
  { href: "/admin/shipments", label: "Shipments", icon: Ship },
  { href: "/admin/warehouse", label: "Warehouse", icon: Boxes },
  { href: "/admin/activity", label: "Activity log", icon: History },
  { href: "/admin/queue", label: "Operational Queue", icon: ListChecks },
  { href: "/admin/notifications", label: "Notifications", icon: Megaphone },
  { href: "/admin/staff", label: "Staff & Roles", icon: UserCog },
  { href: "/admin/settings", label: "Settings", icon: Settings },
  { href: "/admin/ai", label: "AI Copilot", icon: Sparkles },
];

/* ─── Sidebar sections (grouped by href mapping into NAV_ITEMS_BASE) ── */
const NAV_SECTIONS: { title: string; hrefs: string[] }[] = [
  { title: "Overview", hrefs: ["/admin", "/admin/queue"] },
  { title: "Commerce", hrefs: ["/admin/orders", "/admin/customers", "/admin/payments", "/admin/quotes"] },
  {
    title: "Fulfilment",
    hrefs: ["/admin/sourcing", "/admin/warehouse", "/admin/shipments"],
  },
  {
    title: "Catalog",
    hrefs: ["/admin/products", "/admin/trending", "/admin/marketplaces", "/admin/rates"],
  },
  {
    title: "Workspace",
    hrefs: ["/admin/activity", "/admin/notifications", "/admin/staff", "/admin/settings", "/admin/ai"],
  },
];

/* Search results now come from the ⌘K command palette, which owns its own
 * route + action registry. `SearchResult`/`ALL_ROUTES` were the old page-only
 * dropdown's data source and have been removed with it. */

/* ─── Realtime: tables whose writes invalidate the admin shell ────
 * source_products is here because the Products screen and the dashboard's
 * category badges read it, and without a membership it only ever refreshed on
 * an unrelated order write. It also means a pin written by another staff tab
 * lands on /admin/trending without any extra subscription.
 *
 * product_events is deliberately NOT added: one customer view per product per
 * 60 s would bump every unfiltered listener — the dashboard reloads its whole
 * rollup set on any burst — so a busy shop would keep Mission Control
 * re-querying all day. Trending refreshes that ledger through its own buttons. */
const LIVE_TABLES = [
  "orders",
  "sourcing_requests",
  "notifications",
  "shipments",
  "source_products",
  "payments",
] as const;
const LIVE_CHANNEL_NAME = "admin-live";

// Module scope, not state: the layout can remount before the previous
// removeChannel() has been acknowledged, and supabase.channel() hands back the
// instance still registered under that name rather than a fresh one.
let liveChannel: RealtimeChannel | null = null;
let liveLayoutMounts = 0;

/* ─── Sidebar layout ────────────────────────────────────────────── */
export default function ProtectedLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const router = useRouter();
  const pathname = usePathname().replace(/\/$/, "");
  const [isAuthenticated, setIsAuthenticated] = useState<boolean | null>(null);
  // Verified session, but the role could not be established. Distinct from
  // isAuthenticated=false so the UI says WHY instead of silently looping the
  // staff member back through the login screen.
  const [roleError, setRoleError] = useState<string | null>(null);
  const roleRetryRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [online, setOnline] = useState(true);
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [railCollapsed, setCollapsed] = useState(false);
  const collapsed = railCollapsed && !sidebarOpen;
  useLoaderEffect(() => {
    try { setCollapsed(localStorage.getItem("cs-admin-rail") === "collapsed"); } catch { /* use default width */ }
    setOnline(navigator.onLine);
  }, []);

  function toggleRail() {
    setCollapsed(!collapsed);
    try { localStorage.setItem("cs-admin-rail", collapsed ? "expanded" : "collapsed"); } catch { /* session only */ }
  }
  const menuButton = useRef<HTMLButtonElement>(null);
  const closeButton = useRef<HTMLButtonElement>(null);
  const content = useRef<HTMLElement>(null);
  useEffect(() => {
    content.current?.scrollTo(0, 0);
  }, [pathname]);
  useEffect(() => {
    if (!sidebarOpen) return;
    const main = content.current;
    const trigger = menuButton.current;
    if (main) main.inert = true;
    closeButton.current?.focus();
    const close = () => setSidebarOpen(false);
    const escape = (e: KeyboardEvent) => { if (e.key === "Escape") close(); };
    const desktop = window.matchMedia("(min-width: 48rem)");
    desktop.addEventListener("change", close);
    window.addEventListener("keydown", escape);
    return () => {
      desktop.removeEventListener("change", close);
      window.removeEventListener("keydown", escape);
      if (main) main.inert = false;
      trigger?.focus();
    };
  }, [sidebarOpen]);
  // Starting empty meant one failed head-count (or a slow first batch) left the
  // whole navigation blank — the sidebar renders nothing for missing items.
  const [navItems, setNavItems] = useState<NavItem[]>(
    NAV_ITEMS_BASE.map((item) => ({ ...item, badge: null }))
  );
  const [notifCount, setNotifCount] = useState(0);
  const [adminName, setAdminName] = useState("Admin");
  const [adminEmail, setAdminEmail] = useState("");
  const [adminRole, setAdminRole] = useState("admin");
  const liveConnected = useLiveConnected();
  const liveVersion = useLiveVersion(
    ["orders", "payments", "sourcing_requests", "shipments", "notifications"]
  );
  const [paletteOpen, setPaletteOpen] = useState(false);

  /* ─── Auth check ─────────────────────────────────────────── */
  useEffect(() => {
    let disposed = false;
    let verifiedId: string | undefined;
    const handleUnauthorized = () => {
      if (disposed) return;
      if (isDevBuild && hasAdminFallbackSession()) {
        setIsAuthenticated(true);
        return;
      }
      router.replace("/admin/login");
    };
    const checkAuth = async () => {
      if (disposed) return;
      try {
        if (isDevBuild && hasAdminFallbackSession()) {
          setIsAuthenticated(true);
          return;
        }
        const {
          data: { session },
        } = await supabase.auth.getSession();
        if (disposed) return;
        if (!session) {
          router.replace("/admin/login");
          return;
        }
        // Role gate: a valid customer/supplier session must NOT reach the
        // admin shell. RLS still protects the data; this keeps non-staff out
        // of the UI entirely.
        //
        // `auth_context()` is the SERVER's view: it applies the same predicates
        // the RLS policies do (role + profiles.is_active + staff_profiles
        // .is_active). Reading `profiles.role` here instead was the bug that let
        // a deactivated staff member into an admin shell where every query
        // returned zero rows.
        verifiedId = session.user.id;
        const { data: ctx, error } = await supabase.rpc("auth_context");
        if (disposed) return;
        const context = (ctx ?? null) as {
          authenticated?: boolean;
          active?: boolean;
          role?: string | null;
          staff_role?: string | null;
          is_staff?: boolean;
          is_super_admin?: boolean;
        } | null;

        // A transport failure is not a verdict about this person's role. It
        // used to fall into the same branch as "not staff", which signed the
        // staff member out and bounced them to /admin/login — the classic
        // "Mission Control keeps kicking me out" symptom on flaky links.
        if (error) {
          if (isNetworkError(error)) {
            console.warn("[admin] role check unreachable, retrying:", error.message);
            setOnline(false);
            if (roleRetryRef.current == null) {
              roleRetryRef.current = setTimeout(() => {
                roleRetryRef.current = null;
                setOnline(true);
                checkAuth();
              }, 4000);
            }
            return;
          }
          console.warn("[admin] role check rejected by the server:", error.code, error.message);
          // RLS answered but hid the row (missing SELECT policy on profiles is
          // a real, previously-shipped failure mode) → do not sign out, show
          // the honest state instead of an infinite login loop.
          setIsAuthenticated(null);
          setRoleError(
            "Your session is valid but the server won't reveal your role. " +
              "Ask an admin to check the profiles read policy."
          );
          return;
        }

        const role = context?.role ?? "";
        // `is_staff` from the server already includes the active checks, so it,
        // not the raw role, decides. `isStaffRole(role)` remains as the
        // belt-and-braces check that the role is one this build understands.
        if (context?.is_staff !== true || context.active === false || context.authenticated === false || !isStaffRole(role)) {
          if (!context) {
            // Authenticated, no error, no answer → the profile record is
            // missing for this user id. Signing out hides that data bug behind
            // a login wall the staff member keeps re-passing.
            setIsAuthenticated(null);
            setRoleError(
              "No profile row exists for this account, so its role can't be verified. " +
                "An admin needs to create the profile before this login can open Mission Control."
            );
            return;
          }
          if (context.authenticated && context.active === false) {
            // Disabled account. Deliberately NOT signed out here: the auth
            // listener redirects to /admin/login on SIGNED_OUT, which would
            // throw away the one sentence that explains what happened. The
            // server has already revoked this account's sessions, so the
            // session cannot be refreshed; "Switch account" on the notice
            // below is the exit.
            setIsAuthenticated(null);
            setRoleError(
              isStaffRole(context.role ?? "")
                ? "This staff account is deactivated. Ask a super admin to reactivate it, then sign in again."
                : "This account is not a staff account."
            );
            return;
          }
          await supabase.auth.signOut({ scope: "local" });
          handleUnauthorized();
          return;
        }
        setRoleError(null);
        setIsAuthenticated(true);
        setAdminRole(role);
        setAdminName(
          session.user?.user_metadata?.full_name ||
            session.user?.email?.split("@")[0] ||
            "Admin"
        );
        setAdminEmail(session.user?.email || "");
      } catch (e) {
        if (disposed) return;
        if (isNetworkError(e)) {
          console.warn("[admin] role check threw a network error:", e);
          setOnline(false);
          if (roleRetryRef.current == null) {
            roleRetryRef.current = setTimeout(() => {
              roleRetryRef.current = null;
              setOnline(true);
              checkAuth();
            }, 4000);
          }
          return;
        }
        console.error("[admin] role check failed:", e);
        handleUnauthorized();
      }
    };
    checkAuth();
    const {
      data: { subscription },
    } = supabase.auth.onAuthStateChange((_e, session) => {
      if (disposed || (isDevBuild && hasAdminFallbackSession())) return;
      if (!session || (verifiedId && session.user.id !== verifiedId)) {
        // Discard the previous account's mounted data and any late auth answer.
        disposed = true;
        invalidatePermissions();
        setIsAuthenticated(null);
        setRoleError(null);
        if (!session) router.replace("/admin/login");
        else window.location.reload();
      }
    });
    return () => {
      disposed = true;
      subscription.unsubscribe();
      if (roleRetryRef.current) {
        clearTimeout(roleRetryRef.current);
        roleRetryRef.current = null;
      }
    };
  }, [router]);

  /* ─── Connectivity ───────────────────────────────────────── */
  useEffect(() => {
    const sync = () => setOnline(navigator.onLine);
    window.addEventListener("online", sync);
    window.addEventListener("offline", sync);
    return () => {
      window.removeEventListener("online", sync);
      window.removeEventListener("offline", sync);
    };
  }, []);

  /* ─── Realtime: one channel shared by the whole admin shell ── */
  useEffect(() => {
    if (!isAuthenticated || !online) return;

    liveLayoutMounts += 1;

    if (!liveChannel) {
      const channel = supabase.channel(LIVE_CHANNEL_NAME);
      liveChannel = channel;

      for (const table of LIVE_TABLES) {
        channel.on(
          "postgres_changes",
          { event: "*", schema: "public", table },
          () => bumpLive([table])
        );
      }

      channel.subscribe((status) => {
        if (liveChannel !== channel) return;
        // A dropped socket must flip the indicator off; only acking SUBSCRIBED
        // left "Live" glowing over a dead channel.
        if (status !== "SUBSCRIBED") {
          setLiveConnected(false);
          return;
        }
        setLiveConnected(true);
        // Anything written between the first data fetch and this ack is
        // invisible to us, so let every subscriber catch up once.
        bumpLive([...LIVE_TABLES]);
      });
    }

    return () => {
      liveLayoutMounts -= 1;
      // React's dev double-mount tears down and remounts synchronously, before
      // this microtask runs; the remount has already claimed the counter, so
      // only a real unmount reaches removeChannel().
      queueMicrotask(() => {
        if (liveLayoutMounts > 0 || !liveChannel) return;
        const closing = liveChannel;
        liveChannel = null;
        setLiveConnected(false);
        void supabase.removeChannel(closing);
      });
    };
  }, [isAuthenticated, online]);

  /* ─── Fetch badge counts & notifications ─────────────────── */
  useEffect(() => {
    if (!isAuthenticated) return;
    let disposed = false;

    (async () => {
      try {
        // Notification count first, but in the same batch: awaiting it on its
        // own added a full round trip before the four badges even started.
        // The live table flags read state with the boolean `read`; there is no
        // `read_at` column to null-check.
        const [
          notifRes,
          ordersRes,
          paymentsRes,
          sourcingRes,
          shipmentsRes,
        ] = await Promise.all([
          supabase
            .from("notifications")
            .select("id", { count: "exact", head: true })
            .eq("read", false),
          supabase
            .from("admin_orders_view")
            .select("id", { count: "exact", head: true })
            .in("status", ["pending", "confirmed", "purchasing"]),
          supabase
            .from("payments")
            .select("id", { count: "exact", head: true })
            .eq("status", "pending"),
          supabase
            .from("admin_sourcing_view")
            .select("id", { count: "exact", head: true })
            .eq("status", "pending"),
          supabase
            .from("shipments")
            .select("id", { count: "exact", head: true })
            .in("status", ["preparing", "loaded", "in_transit", "customs"]),
        ]);

        // A count query can fail (RLS/view not deployed/network) and would
        // otherwise be silently shown as "0 pending" — a false all-clear. Warn.
        for (const [label, res] of [
          ["notifications", notifRes],
          ["orders", ordersRes],
          ["payments", paymentsRes],
          ["sourcing", sourcingRes],
          ["shipments", shipmentsRes],
        ] as const) {
          if (res.error)
            console.warn(`[admin badges] ${label} count failed:`, res.error.message);
        }

        if (disposed) return;
        setNotifCount(notifRes.error ? 0 : (notifRes.count ?? 0));

        const badgeMap: Record<string, number> = {};
        if (ordersRes.count && ordersRes.count > 0)
          badgeMap["/admin/orders"] = ordersRes.count;
        if (paymentsRes.count && paymentsRes.count > 0)
          badgeMap["/admin/payments"] = paymentsRes.count;
        if (sourcingRes.count && sourcingRes.count > 0)
          badgeMap["/admin/sourcing"] = sourcingRes.count;
        if (shipmentsRes.count && shipmentsRes.count > 0)
          badgeMap["/admin/shipments"] = shipmentsRes.count;

        setNavItems(
          NAV_ITEMS_BASE.map((item) => ({
            ...item,
            badge: badgeMap[item.href] || null,
          }))
        );
      } catch (err) {
        if (disposed) return;
        console.warn("[admin badges] count fetch failed:", err);
        setNavItems(
          NAV_ITEMS_BASE.map((item) => ({ ...item, badge: null }))
        );
      }
    })();
    return () => { disposed = true; };
    // Nav badges used to be computed once at mount, so "3 pending orders"
    // stayed on screen all day. liveVersion only moves while connected.
  }, [isAuthenticated, liveVersion]);

  /* ─── Notification badge: polled only as the no-Realtime fallback ── */
  useEffect(() => {
    if (!isAuthenticated || !online || liveConnected) return;
    let disposed = false;
    const interval = setInterval(async () => {
      const { count, error } = await supabase
        .from("notifications")
        .select("id", { count: "exact", head: true })
        .eq("read", false);
      if (disposed) return;
      if (error) console.warn("[admin badges] notification poll failed:", error.message);
      setNotifCount(error ? 0 : (count ?? 0));
    }, 30000);
    return () => { disposed = true; clearInterval(interval); };
  }, [isAuthenticated, liveConnected, online]);

  /* Search now lives in the ⌘K command palette (components/admin/CommandPalette),
   * which owns its own query state and ranks across pages AND actions. The old
   * page-only dropdown that lived here is gone. */

  /* ─── ⌘K / Ctrl+K opens the command palette ──────────────── */
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (!sidebarOpen && (e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setPaletteOpen((v) => !v);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [sidebarOpen]);

  if (isAuthenticated === null) {
    if (roleError) {
      return (
        <div className="flex h-full min-h-screen items-center justify-center bg-[var(--admin-canvas)] p-6">
          <div className="admin-card w-full max-w-md p-6 text-center">
            <div className="mx-auto flex h-11 w-11 items-center justify-center rounded-2xl bg-amber-50 text-amber-600 ring-1 ring-inset ring-amber-500/20 dark:bg-amber-500/12 dark:text-amber-400">
              <Circle className="h-5 w-5" />
            </div>
            <p className="mt-4 text-[14px] font-bold text-[var(--admin-text)]">
              Signed in, but access could not be confirmed
            </p>
            <p className="mt-2 text-[13px] leading-relaxed text-[var(--admin-text-muted)]">
              {roleError}
            </p>
            <div className="mt-5 flex items-center justify-center gap-2">
              <button
                onClick={() => {
                  setRoleError(null);
                  setIsAuthenticated(null);
                  window.location.reload();
                }}
                className="admin-btn-primary"
              >
                Try again
              </button>
              <button
                onClick={async () => {
                  await supabase.auth.signOut({ scope: "local" });
                  router.replace("/admin/login");
                }}
                className="admin-btn-outline"
              >
                Switch account
              </button>
            </div>
          </div>
        </div>
      );
    }
    return (
      <div className="flex h-full min-h-screen items-center justify-center bg-[var(--admin-canvas)]">
        <div className="flex flex-col items-center gap-3.5">
          <div className="relative">
            <Loader2 className="h-9 w-9 animate-spin text-brand-500" />
            <div className="absolute inset-0 h-9 w-9 rounded-full border-2 border-brand-500/20" />
          </div>
          <p className="text-[12.5px] font-medium text-[var(--admin-text-muted)]">
            {online ? "Loading ChinaSuuq Mission Control…" : "Reconnecting to the server…"}
          </p>
        </div>
      </div>
    );
  }

  const handleSignOut = async () => {
    await supabase.auth.signOut({ scope: "local" });
    router.replace("/admin/login");
  };

  const isActive = (item: NavItem) =>
    item.match
      ? item.match.includes(pathname)
      : pathname.startsWith(item.href);

  const currentPageTitle = (() => {
    const exact = NAV_ITEMS_BASE.find((item) =>
      (item.match ?? [item.href]).includes(pathname)
    );
    if (exact) return exact.label;
    const prefixed = [...NAV_ITEMS_BASE]
      .sort((a, b) => b.href.length - a.href.length)
      .find((item) => pathname.startsWith(item.href));
    return prefixed?.label ?? "Dashboard";
  })();

  return (
    <ToastProvider>
      <div className="admin-shell flex h-dvh overflow-hidden bg-[var(--admin-canvas)] text-[var(--admin-text)]">
        {/* ─── Sidebar ──────────────────────────────────────── */}
        <aside
          id="admin-rail"
          className={cn(
            "fixed inset-y-0 left-0 z-50 flex shrink-0 flex-col bg-[var(--admin-rail)] text-white transition-[width,transform] duration-300 ease-[var(--ease-out-quint)] md:static",
            collapsed ? "w-[76px]" : "w-[230px]",
            sidebarOpen
              ? "translate-x-0"
              : "invisible -translate-x-full md:visible md:translate-x-0"
          )}
        >
          {/* Logo */}
          <div
            className={cn(
              "relative flex h-16 items-center gap-3 border-b border-white/[0.06] px-4",
              collapsed && "justify-center px-0"
            )}
          >
            <Link href="/admin" onClick={() => setSidebarOpen(false)} className="flex min-w-0 items-center gap-3">
              <img
                src="/admin/icons/mark.webp"
                alt="ChinaSuuq"
                className="h-10 w-10 shrink-0 rounded-xl bg-white object-contain"
              />
              {!collapsed && <span className="truncate text-sm font-semibold tracking-tight text-white">China<span className="text-brand-500">Suuq</span><br/><small className="font-medium text-white/65">Operations</small></span>}
            </Link>
            <button
              ref={closeButton}
              onClick={() => setSidebarOpen(false)}
              className="absolute right-3 top-1/2 -translate-y-1/2 rounded-lg p-1 text-white/60 transition-colors hover:bg-white/10 hover:text-white md:hidden"
              aria-label="Close menu"
            >
              <X className="h-5 w-5" />
            </button>
          </div>

          {/* Nav sections */}
          <nav aria-label="Administration" className="scrollbar-slim flex-1 overflow-y-auto px-2.5 py-3">
            {NAV_SECTIONS.map((section) => {
              const sectionItems = section.hrefs
                .map((href) => navItems.find((n) => n.href === href))
                .filter((n): n is NavItem => Boolean(n));
              if (sectionItems.length === 0) return null;
              return (
                <div key={section.title} className="mb-4 last:mb-0">
                  {!collapsed && (
                    <p className="mb-1.5 px-2.5 text-[9.5px] font-bold uppercase tracking-[0.16em] text-white/55">
                      {section.title}
                    </p>
                  )}
                  {collapsed && <div className="mx-2 mb-2 h-px bg-white/[0.06]" />}
                  <div className="space-y-0.5">
                    {sectionItems.map((item) => {
                      const Icon = item.icon;
                      const active = isActive(item);
                      return (
                        <Link
                          key={item.href}
                          href={item.href}
                          onClick={() => setSidebarOpen(false)}
                          title={collapsed ? item.label : undefined}
                          aria-label={item.label} aria-current={active ? "page" : undefined}
                          className={cn(
                            "group relative flex items-center gap-2.5 rounded-[10px] px-2.5 py-2 text-[13px] font-medium transition-all duration-150",
                            collapsed && "justify-center px-0 py-2.5",
                            active
                              ? "bg-brand-500/15 text-white shadow-[inset_0_1px_0_rgba(255,255,255,0.07)]"
                              : "text-white/75 hover:bg-white/[0.05] hover:text-white/85"
                          )}
                        >
                          {/* Active rail */}
                          <span
                            className={cn(
                              "absolute left-0 top-1/2 h-5 w-[2.5px] -translate-y-1/2 rounded-r-full bg-brand-500 transition-all duration-200",
                              active ? "opacity-100" : "scale-y-0 opacity-0"
                            )}
                          />
                          <Icon
                            className={cn(
                              "shrink-0 transition-colors",
                              collapsed ? "h-[19px] w-[19px]" : "h-[17px] w-[17px]",
                              active ? "text-brand-400" : "text-white/60 group-hover:text-white/70"
                            )}
                          />
                          {!collapsed && (
                            <span className="flex-1 truncate">{item.label}</span>
                          )}
                          {!collapsed && item.badge && item.badge > 0 && (
                            <span className="admin-num min-w-[20px] rounded-full bg-brand-500 px-1.5 py-px text-center text-[10px] font-bold text-white">
                              {item.badge > 99 ? "99+" : item.badge}
                            </span>
                          )}
                          {collapsed && item.badge && item.badge > 0 && (
                            <span className="absolute right-2 top-2 h-1.5 w-1.5 rounded-full bg-brand-500 ring-2 ring-[var(--admin-rail)]" />
                          )}
                        </Link>
                      );
                    })}
                  </div>
                </div>
              );
            })}
          </nav>

          {/* ─── Bottom: collapse toggle + sign out ─────────── */}
          <div className="space-y-0.5 border-t border-white/[0.07] p-2.5">
            <button
              onClick={toggleRail}
              className={cn(
                "hidden w-full items-center gap-2.5 rounded-[10px] px-2.5 py-2 text-[12.5px] font-medium text-white/60 transition-all hover:bg-white/[0.05] hover:text-white/80 md:flex",
                collapsed && "justify-center px-0"
              )}
              title={collapsed ? "Expand sidebar" : "Collapse sidebar"}
            >
              <ChevronLeft
                className={cn(
                  "h-[17px] w-[17px] shrink-0 transition-transform duration-300",
                  collapsed && "rotate-180"
                )}
              />
              {!collapsed && <span>Collapse</span>}
            </button>

            <button
              aria-label="Sign out"
              onClick={handleSignOut}
              className={cn(
                "flex w-full items-center gap-2.5 rounded-[10px] px-2.5 py-2 text-[12.5px] font-medium text-rose-300/70 transition-all hover:bg-rose-500/10 hover:text-rose-200",
                collapsed && "justify-center px-0"
              )}
            >
              <LogOut className="h-[17px] w-[17px] shrink-0" />
              {!collapsed && <span>Sign Out</span>}
            </button>
          </div>
        </aside>

        {/* ─── Backdrop for mobile ──────────────────────────── */}
        {sidebarOpen && (
          <div
            className="fixed inset-0 z-40 bg-black/50 backdrop-blur-sm md:hidden"
            onClick={() => setSidebarOpen(false)}
          />
        )}

        {/* ─── Main content ─────────────────────────────────── */}
        <main ref={content} className="admin-main min-w-0 flex-1 overflow-auto">
          {/* Topbar */}
          <header className="sticky top-0 z-30 flex h-16 items-center gap-3 border-b border-[var(--admin-border)] bg-[var(--admin-glass)] px-4 backdrop-blur-xl backdrop-saturate-150 md:gap-4 md:px-7">
            <button
              ref={menuButton}
              aria-controls="admin-rail"
              aria-expanded={sidebarOpen}
              onClick={() => setSidebarOpen(true)}
              className="admin-icon-btn -ml-1.5 shrink-0 md:hidden"
              aria-label="Open menu"
            >
              <Menu className="h-5 w-5" />
            </button>

            <Link href="/admin" className="mr-auto shrink-0 md:hidden" aria-label="ChinaSuuq dashboard">
              <img src="/admin/icons/mark.webp" alt="ChinaSuuq" width="40" height="40" className="rounded-xl object-contain" />
            </Link>
            {/* Breadcrumb */}
            <div className="hidden min-w-0 flex-1 items-center gap-2 text-[12px] md:flex">
              <span className="hidden font-medium text-[var(--admin-text-faint)] sm:inline">
                {NAV_SECTIONS.find(group => group.hrefs.includes(pathname))?.title || "Admin"}
              </span>
              <ChevronRight className="hidden h-3 w-3 shrink-0 text-[var(--admin-text-faint)] opacity-60 sm:inline" />
              <span className="truncate font-bold tracking-[-0.01em] text-[var(--admin-text)]">
                {currentPageTitle}
              </span>
              {!online && (
                <span className="ml-1 inline-flex shrink-0 items-center gap-1 rounded-full bg-amber-500/12 px-2 py-0.5 text-[10px] font-bold uppercase tracking-wide text-amber-600 dark:text-amber-400">
                  Reconnecting
                </span>
              )}
            </div>

            <div className="flex shrink-0 items-center gap-1.5 sm:gap-2.5">
              {/* Live status — only while the shell is authenticated and online */}
              <div className="hidden sm:block">
                <LivePill connected={liveConnected && online} />
              </div>

              {/* Theme toggle */}
              <ThemeToggle />

              {/* Command palette trigger */}
              <button
                onClick={() => setPaletteOpen(true)}
                className="group flex h-9 items-center gap-2 rounded-xl border border-[var(--admin-border)] bg-[var(--admin-surface)] px-2.5 text-[var(--admin-text-faint)] transition-colors hover:border-[var(--admin-border-strong)] hover:text-[var(--admin-text-muted)]"
                aria-label="Open command palette"
                title="Search pages and actions (⌘K)"
              >
                <Search className="h-4 w-4 shrink-0" />
                <span className="hidden text-[12.5px] font-medium lg:inline">Search…</span>
                <kbd className="hidden shrink-0 rounded border border-[var(--admin-border)] bg-[var(--admin-surface-2)] px-1.5 py-0.5 text-[10px] font-semibold lg:block">
                  ⌘K
                </kbd>
              </button>

              {/* Notification bell */}
              <Link
                href="/admin/notifications"
                aria-label={notifCount > 0 ? `Notifications (${notifCount} unread)` : "Notifications"}
                className="admin-icon-btn relative"
              >
                <Bell className="h-[18px] w-[18px]" />
                {notifCount > 0 && (
                  <span className="admin-num absolute -right-0.5 -top-0.5 flex h-4 min-w-[16px] items-center justify-center rounded-full bg-brand-500 px-1 text-[9px] font-bold text-dark-950 ring-2 ring-[var(--admin-glass)]">
                    {notifCount > 99 ? "99+" : notifCount}
                  </span>
                )}
              </Link>

              <div className="hidden h-6 w-px bg-[var(--admin-border)] sm:block" />

              {/* Admin chip */}
              <Link href="/admin/settings" aria-label="Account settings"
                className="operator-link flex items-center gap-2.5"
                title={adminEmail || "Settings"}
              >
                <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-gradient-to-br from-brand-500 to-brand-700 text-[11px] font-bold text-white shadow-sm shadow-brand-500/30">
                  {adminName.charAt(0).toUpperCase()}
                </div>
                <div className="hidden min-w-0 max-w-40 leading-tight lg:block">
                  <p className="truncate text-[12.5px] font-semibold text-[var(--admin-text)]">
                    {adminName}
                  </p>
                  <p className="flex items-center gap-1 text-[9.5px] font-bold uppercase tracking-[0.08em] text-[var(--admin-text-faint)]">
                    <Circle className="h-1.5 w-1.5 fill-current text-emerald-500" />
                    {adminRole.replaceAll("_", " ")}
                  </p>
                </div>
              </Link>
            </div>
          </header>

          {!online && (
            <div role="status" className="bg-amber-100 px-4 py-2 text-center text-xs font-medium text-amber-900">
              Offline. Check your connection before saving changes.
            </div>
          )}
          {/* Page content */}
          <div className="admin-body mx-auto w-full max-w-[1600px] px-4 py-5 sm:px-6 md:px-7 md:py-7">
            {children}
          </div>
        </main>

        <CommandPalette open={paletteOpen} onOpenChange={setPaletteOpen} />
      </div>
    </ToastProvider>
  );
}
