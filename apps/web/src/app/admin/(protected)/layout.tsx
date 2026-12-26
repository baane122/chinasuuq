"use client";

import "./workspace.css";
import "./shell.css";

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
  ChevronRight,
  LayoutDashboard,
  PanelsTopLeft,
  Smartphone,
  ScanSearch,
  MessageCircle,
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
  LogOut,
  Menu,
  X,
  Bell,
  PanelLeftClose,
  PanelLeftOpen,
  Check,
  Pin,
  Store,
  ArrowUpRight,
  Search,
  Circle,
  Sparkles,
  History,
  ListChecks,
  Megaphone,
  Flame,
} from "lucide-react";
import { ToastProvider } from "@/components/admin/Toast";
import { ThemeToggle } from "@/components/admin/ThemeToggle";
import { LivePill } from "@/components/admin/ui";
import { CommandPalette } from "@/components/admin/CommandPalette";
import { usePanelFocus } from "@/components/admin/usePanelFocus";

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
  { href: "/admin/mobile", label: "Mobile home", icon: Smartphone },
  { href: "/admin/market-search", label: "Unified search", icon: ScanSearch },
  { href: "/admin/landing", label: "Website studio", icon: PanelsTopLeft },
  { href: "/admin/whatsapp", label: "WhatsApp templates", icon: MessageCircle },
  { href: "/admin/customers", label: "Customers", icon: Users },
  { href: "/admin/products", label: "Products", icon: Package },
  { href: "/admin/trending", label: "Trending", icon: Flame },
  { href: "/admin/orders", label: "Orders", icon: ShoppingBag },
  { href: "/admin/payments", label: "Payments", icon: CreditCard },
  { href: "/admin/revenue", label: "Revenue & profit", icon: BadgeDollarSign },
  { href: "/admin/rates", label: "Exchange Rates", icon: BarChart3 },
  { href: "/admin/sourcing", label: "Sourcing", icon: ClipboardList },
  { href: "/admin/quotes", label: "Quotes", icon: BadgeDollarSign },
  { href: "/admin/shipments", label: "Shipments", icon: Ship },
  { href: "/admin/warehouse", label: "Warehouse", icon: Boxes },
  { href: "/admin/activity", label: "Activity log", icon: History },
  { href: "/admin/queue", label: "Work queue", icon: ListChecks },
  { href: "/admin/notifications", label: "Notifications", icon: Megaphone },
  { href: "/admin/staff", label: "Staff & Roles", icon: UserCog },
  { href: "/admin/settings", label: "Settings", icon: Settings },
  { href: "/admin/ai", label: "AI Copilot", icon: Sparkles },
];

/* ─── Sidebar sections (grouped by href mapping into NAV_ITEMS_BASE) ── */
const FIXED_LINKS = ["/admin", "/admin/queue", "/admin/mobile", "/admin/market-search", "/admin/whatsapp"];
const MOBILE_LINKS = [
  { href: "/admin", label: "Overview", icon: LayoutDashboard },
  { href: "/admin/orders", label: "Orders", icon: ShoppingBag },
  { href: "/admin/mobile", label: "Banners", icon: Smartphone },
  { href: "/admin/market-search", label: "Search setup", icon: ScanSearch },
  { href: "/admin/whatsapp", label: "WhatsApp", icon: MessageCircle },
];
const NAV_SECTIONS: { title: string; hrefs: string[] }[] = [
  { title: "Commerce", hrefs: ["/admin/orders", "/admin/customers", "/admin/payments", "/admin/revenue", "/admin/quotes"] },
  {
    title: "Fulfilment",
    hrefs: ["/admin/sourcing", "/admin/warehouse", "/admin/shipments"],
  },
  {
    title: "Catalog",
    hrefs: ["/admin/products", "/admin/trending", "/admin/landing"],
  },
  {
    title: "Workspace",
    hrefs: ["/admin/activity", "/admin/notifications", "/admin/staff", "/admin/settings", "/admin/ai"],
  },
];

// Rate history remains reachable from Currency and can still be pinned.
const SECONDARY_PARENTS: Record<string, string> = { "/admin/rates": "/admin/settings" };
const PIN_SECTIONS = [...NAV_SECTIONS, { title: "Additional tools", hrefs: Object.keys(SECONDARY_PARENTS) }];
const PINNABLE = new Set(PIN_SECTIONS.flatMap(({ hrefs }) => hrefs));

function readPins(key: string): string[] {
  try {
    const entries: unknown = JSON.parse(localStorage.getItem(key) ?? "[]");
    if (Array.isArray(entries)) {
      return [...new Set(entries.filter(href => PINNABLE.has(href)))];
    }
  } catch { /* Private browsing or invalid data. */ }
  return [];
}

function AdminNavigation({
  userId, items, pathname, collapsed, drawerOpen, editing, onEdit, onNavigate,
}: {
  userId: string;
  items: NavItem[];
  pathname: string;
  collapsed: boolean;
  drawerOpen: boolean;
  editing: boolean;
  onEdit: (next: boolean) => void;
  onNavigate: () => void;
}) {
  // The authenticated shell only mounts on the client after the role check.
  const key = `chinasuuq.admin.pins.${userId}`;
  const [pins, setPins] = useState(() => readPins(key));
  const nav = useRef<HTMLElement>(null);
  const editButton = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    const sync = (event: StorageEvent) => {
      if (event.key === key || event.key === null) setPins(readPins(key));
    };
    window.addEventListener("storage", sync);
    return () => window.removeEventListener("storage", sync);
  }, [key]);
  useEffect(() => {
    if (nav.current && !editing && document.activeElement !== editButton.current) {
      nav.current.querySelector("[aria-current]")?.scrollIntoView({ block: "nearest" });
    }
  }, [pathname, drawerOpen, collapsed, editing]);

  function togglePin(href: string) {
    const next = pins.includes(href) ? pins.filter(pin => pin !== href) : [...pins, href];
    setPins(next);
    try { localStorage.setItem(key, JSON.stringify(next)); } catch { /* Session only. */ }
  }
  const routes = new Map(items.map(item => [item.href, item]));
  const activePath = pins.includes(pathname) ? pathname : (SECONDARY_PARENTS[pathname] ?? pathname);
  const sections = editing ? PIN_SECTIONS : [
    { title: "Quick access", hrefs: [...FIXED_LINKS, ...pins] },
    ...NAV_SECTIONS.map(section => ({
      ...section, hrefs: section.hrefs.filter(href => !pins.includes(href)),
    })),
  ];

  return (
    <nav ref={nav} aria-label="Administration" className="rail-nav"
      onKeyDown={event => {
        if (editing && event.key === "Escape") {
          event.preventDefault();
          onEdit(false);
          editButton.current?.focus();
        }
      }}
    >
      {!collapsed && (
        <div className="rail-edit" data-editing={editing}>
          <span>{editing ? "Pin pages" : "Quick access"}</span>
          <button type="button" ref={editButton}
            aria-label={editing ? "Done editing quick access" : "Edit quick access"}
            onClick={() => {
              nav.current?.scrollTo(0, 0);
              onEdit(!editing);
            }}
          >
            {editing ? <Check size={14} /> : <Pin size={13} />}
            {editing ? "Done" : "Edit"}
          </button>
        </div>
      )}
      {sections.map(({ title, hrefs }) => hrefs.length > 0 && (
        <div className="rail-group" key={title} role="group" aria-label={title}>
          {!collapsed && title !== "Quick access" && <p>{title}</p>}
          {hrefs.map(href => {
            const item = routes.get(href);
            if (!item) return null;
            const { icon: Icon, label, badge } = item;
            const active = item.match ? item.match.includes(activePath)
              : activePath === href || activePath.startsWith(href + "/");
            if (editing) {
              const pinned = pins.includes(href);
              return (
                <button key={href} className="rail-link" type="button"
                  aria-label={`Pin ${label}`} aria-pressed={pinned}
                  onClick={() => togglePin(href)}
                >
                  <Icon size={17} />
                  <span>{label}</span>
                  <span className="rail-check">{pinned && <Check size={13} />}</span>
                </button>
              );
            }
            return (
              <Link key={href} href={href} className="rail-link" onClick={onNavigate}
                title={collapsed ? label : undefined} aria-label={label}
                aria-current={active ? "page" : undefined}
              >
                <Icon size={collapsed ? 19 : 17} />
                {!collapsed && <span>{label}</span>}
                {!!badge && <span className="rail-count">{badge > 99 ? "99+" : badge}</span>}
              </Link>
            );
          })}
        </div>
      ))}
    </nav>
  );
}

function AdminBrand({ compact = false, onNavigate }: { compact?: boolean; onNavigate?: () => void }) {
  return (
    <Link href="/admin" className="rail-brand" aria-label="ChinaSuuq dashboard" onClick={onNavigate}>
      <img src="/icons/chinasuuq-192.png" width="40" height="40" alt="ChinaSuuq" />
      {!compact && <span>China<b>Suuq</b><small>Unified Market</small></span>}
    </Link>
  );
}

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
  const [shortcut, setShortcut] = useState("Ctrl K");
  const collapsed = railCollapsed && !sidebarOpen;
  useLoaderEffect(() => {
    try { setCollapsed(localStorage.getItem("cs-admin-rail") === "collapsed"); } catch { /* use default width */ }
    setOnline(navigator.onLine);
    if (/Mac|iPhone|iPad/.test(navigator.userAgent)) setShortcut("⌘ K");
  }, []);

  const [editingPins, setEditingPins] = useState(false);
  function toggleRail() {
    setEditingPins(false);
    setCollapsed(!collapsed);
    try { localStorage.setItem("cs-admin-rail", collapsed ? "expanded" : "collapsed"); } catch { /* session only */ }
  }
  function closeMenu() {
    setEditingPins(false);
    setSidebarOpen(false);
  }
  const menuButton = useRef<HTMLButtonElement>(null);
  const rail = usePanelFocus<HTMLElement>(sidebarOpen, closeMenu);
  const content = useRef<HTMLElement>(null);
  useEffect(() => {
    content.current?.scrollTo(0, 0);
  }, [pathname]);
  useEffect(() => {
    if (!sidebarOpen) return;
    const desktop = window.matchMedia("(min-width: 48rem)");
    const trigger = menuButton.current;
    desktop.addEventListener("change", closeMenu);
    return () => {
      desktop.removeEventListener("change", closeMenu);
      trigger?.focus({ preventScroll: true });
    };
  }, [sidebarOpen]);
  // Starting empty meant one failed head-count (or a slow first batch) left the
  // whole navigation blank — the sidebar renders nothing for missing items.
  const [navItems, setNavItems] = useState<NavItem[]>(
    NAV_ITEMS_BASE.map((item) => ({ ...item, badge: null }))
  );
  const [notifCount, setNotifCount] = useState(0);
  const [adminId, setAdminId] = useState("dev");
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
    // Resume only storefront tools. Never propagate a query string, record ID or arbitrary return URL.
    const signIn = () => {
      const target = window.location.pathname.match(/^\/admin\/(mobile|whatsapp|market-search|landing|rates|marketplaces)\/?$/);
      const tool = target?.[1] === "marketplaces" ? "market-search" : target?.[1];
      router.replace(tool ? "/admin/login/?tool=" + tool : "/admin/login");
    };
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
          signIn();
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
        setAdminId(verifiedId);
        setAdminRole(context.staff_role || role);
        setAdminName(
          (typeof session.user.user_metadata?.full_name === "string" && session.user.user_metadata.full_name.trim()) ||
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
        if (!session) signIn();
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

  const currentPage = navItems.find(item => item.href === pathname);
  const section = NAV_SECTIONS.find(group => group.hrefs.includes(SECONDARY_PARENTS[pathname] ?? pathname));
  const initials = adminName.split(/\s+/).slice(0, 2).map(part => part.charAt(0)).join("").toUpperCase();

  return (
    <ToastProvider>
      <div className="admin-shell flex h-dvh overflow-hidden bg-[var(--admin-canvas)] text-[var(--admin-text)]">
        <aside
          ref={rail}
          id="admin-rail"
          aria-label="Admin menu"
          role={sidebarOpen ? "dialog" : undefined}
          aria-modal={sidebarOpen || undefined}
          data-compact={collapsed}
          data-open={sidebarOpen}
        >
          <div className="rail-head">
            <AdminBrand compact={collapsed} onNavigate={closeMenu} />
            <button type="button" className="rail-close" aria-label="Close menu" onClick={closeMenu}>
              <X size={20} />
            </button>
          </div>
          <AdminNavigation key={adminId} userId={adminId} items={navItems} pathname={pathname}
            collapsed={collapsed} drawerOpen={sidebarOpen} editing={editingPins}
            onEdit={setEditingPins} onNavigate={closeMenu} />
          <footer className="rail-user">
            <Link href="/admin/settings" aria-label="Account settings" title={adminEmail || "Settings"}
              onClick={closeMenu}>
              <span className="rail-avatar">{initials}</span>
              {!collapsed && <span className="rail-identity">
                <strong>{adminName}</strong>
                <span>{adminRole.replaceAll("_", " ")}</span>
              </span>}
            </Link>
            <button type="button" aria-label="Sign out" title="Sign out" onClick={handleSignOut}>
              <LogOut size={17} />
            </button>
          </footer>
        </aside>
        {sidebarOpen && (
          <div className="fixed inset-0 z-40 bg-black/50 backdrop-blur-sm md:hidden" onClick={closeMenu} />
        )}
        <main ref={content} inert={sidebarOpen} className="admin-main min-w-0 flex-1 overflow-auto">
          <header className="desk-toolbar">
            <button ref={menuButton} type="button" aria-controls="admin-rail" aria-expanded={sidebarOpen}
              onClick={() => setSidebarOpen(true)} className="admin-icon-btn md:hidden" aria-label="Open menu">
              <Menu size={21} />
            </button>
            <AdminBrand />
            <button type="button" className="admin-icon-btn hidden md:inline-flex"
              aria-controls="admin-rail" aria-expanded={!collapsed} onClick={toggleRail}
              title={collapsed ? "Expand sidebar" : "Collapse sidebar"}
              aria-label={collapsed ? "Expand sidebar" : "Collapse sidebar"}>
              {collapsed ? <PanelLeftOpen size={19} /> : <PanelLeftClose size={19} />}
            </button>
            <div className="desk-location" aria-label="Current workspace">
              <span>{section?.title ?? "ChinaSuuq"}</span>
              <ChevronRight size={14} aria-hidden />
              <strong>{currentPage?.label ?? "Mission Control"}</strong>
            </div>
            <button type="button" className="toolbar-search"
              onClick={() => setPaletteOpen(true)}
              aria-label="Open command palette" title="Search pages and actions (⌘K or Ctrl+K)">
              <Search size={17} />
              <span>Search pages and actions</span>
              <kbd>{shortcut}</kbd>
            </button>
            <div className="toolbar-actions">
              <LivePill connected={liveConnected && online} className="toolbar-status" />
              <a href="/" target="_blank" rel="noopener noreferrer" className="toolbar-store"
                aria-label="View website in a new tab" title="View website in a new tab">
                <Store size={17} /><span>View website</span><ArrowUpRight size={14} />
              </a>
              <ThemeToggle />
              <Link href="/admin/notifications" className="admin-icon-btn relative"
                aria-label={notifCount > 0 ? `Notifications (${notifCount} unread)` : "Notifications"}>
                <Bell size={19} />
                {notifCount > 0 && <span className="toolbar-count">{notifCount > 99 ? "99+" : notifCount}</span>}
              </Link>
            </div>
          </header>

          {!online && (
            <div role="status" className="bg-amber-100 px-4 py-2 text-center text-xs font-medium text-amber-900">
              Offline. Check your connection before saving changes.
            </div>
          )}
          {/* Page content */}
          <div data-page={pathname.split("/")[2] || "dashboard"} className="admin-body mx-auto w-full max-w-[1600px] px-4 py-5 sm:px-6 md:px-7 md:py-7">
            {children}
          </div>
        </main>

        <nav className="mobile-dock" aria-label="Mobile navigation" inert={sidebarOpen || paletteOpen}>
          {MOBILE_LINKS.map(({ href, label, icon: Icon }) => (
            <Link key={href} href={href} aria-current={pathname === href ? "page" : undefined}>
              <Icon size={19}/>{label}
            </Link>
          ))}
        </nav>
        <CommandPalette open={paletteOpen} onOpenChange={setPaletteOpen} />
      </div>
    </ToastProvider>
  );
}
