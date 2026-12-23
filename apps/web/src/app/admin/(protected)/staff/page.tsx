"use client";

import { useLoaderEffect } from "@/lib/useLoaderEffect";
import { RowWindowBar } from "@/components/admin/RowWindowBar";
import { useRowWindow } from "@/lib/admin/useRowWindow";
import { useState } from "react";
import { supabase } from "@/lib/supabase";
import { adminErrorMessage } from "@/lib/admin/supabase-data";
import { cn, formatDate } from "@/lib/utils";
import { filterTeam, roleLabel } from "@/lib/admin/staff-directory";
import {
  UserCog,
  UserCheck,
  ShieldCheck,
  Layers,
  Plus,
  Pencil,
  Loader2,
  Copy,
  Check,
  Link2,
  Mail,
  AlertTriangle,
  RefreshCw,
  Smartphone,
  Shield,
  Clock,
  ChevronRight,
} from "lucide-react";
import { useToast } from "@/components/admin/Toast";
import ConfirmDialog from "@/components/admin/ConfirmDialog";
import { StatusBadge } from "@/components/admin/StatusBadge";
import {
  PageHeader,
  PageGrid,
  StatCard,
  SearchInput,
  TableShell,
  SidePanel,
  PermissionNotice,
  EMPTY_IMAGES,
} from "@/components/admin/ui";
import {
  useAdminPermissions,
  allowed,
  permissionCheckFailureNotice,
  PERMISSIONS,
} from "@/lib/admin/permissions";

/**
 * WHAT IS NOT AVAILABLE, AND IS SAID SO
 *  - staff_profiles has no permissions column (live: user_id, role,
 *    department, two_factor_enabled, last_active, is_active,
 *    is_super_admin), so nothing here can read or store a per-member
 *    permission list — the role is the only access fact the database keeps.
 *  - profiles has no email column and admin_customers_view returns
 *    NULL::text AS email, so this client CANNOT resolve a sign-in email to an
 *    auth user id. There is no `invitations` table and no web signup page
 *    (accounts are created in the mobile app). Creating an auth user from the
 *    browser would need the service-role key, which is deliberately absent.
 *    INVITE MODEL: paste the invitee's existing auth user id to link a real
 *    staff_profiles row now, or generate a copyable instruction for them to
 *    sign up and send you their id. We NEVER insert an orphan staff_profiles
 *    row without a user_id — that was the original bug (unlinked members).
 *  - Deleting a member is a destructive section gated by the UI permission
 *    model (lib/admin/permissions.ts, staff:delete). Server RLS stays coarse
 *    (any staff/super_admin), so this is an affordance, not a security wall.
 */
interface StaffRow {
  id: string;
  user_id: string | null;
  role: string;
  department: string | null;
  is_active: boolean;
  is_super_admin: boolean;
  last_active?: string | null;
  created_at?: string;
  profiles: { full_name: string | null } | null;
}

const ROLES = [
  "super_admin",
  "operations_director",
  "finance_manager",
  "sourcing_manager",
  "sourcing_agent",
  "purchasing_officer",
  "warehouse_manager",
  "warehouse_operator",
  "quality_inspector",
  "logistics_manager",
  "support_manager",
  "support_agent",
  "content_manager",
];

const PERMISSIONS_NOTE =
  "Per-member permissions are not recorded in the database — access is derived from the role alone.";

/**
 * Department input for the create/edit panels.
 *
 * Declared at module scope on purpose. As a component created inside the page's
 * render body it was a NEW component type on every keystroke, so React unmounted
 * and remounted the <input> each time — the field lost focus after one character.
 */
function DepartmentField({
  value,
  onChange,
  id,
}: {
  value: string;
  onChange: (v: string) => void;
  id: string;
}) {
  return (
    <div>
      <label htmlFor={id} className="admin-label">
        Department
      </label>
      <input
        id={id}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        placeholder="e.g. Sourcing"
        className="admin-input"
      />
      <p className="mt-1.5 text-[11px] text-dark-900/40">{PERMISSIONS_NOTE}</p>
    </div>
  );
}


export default function StaffPage() {
  const { toast } = useToast();
  const perms = useAdminPermissions();
  const canDelete = !perms.loading && allowed(perms, "deleteStaff");
  /** WHY a destructive control is unavailable, stated to the operator. "The
   *  grant is missing" and "the grant could not be read" are different answers;
   *  a staff member who cannot tell them apart either assumes the console is
   *  broken or believes a dead network call was a denial. */
  const permissionCheckFailed = !perms.loading && perms.checksFailed && !canDelete;
  const deleteBlockedReason = canDelete
    ? null
    : perms.loading
      ? "Checking your permission to manage staff access."
      : permissionCheckFailed
      ? "Changing staff access stays unavailable until the permission check can be completed."
      : `Your role can’t manage staff access. Ask a super admin to grant the ${PERMISSIONS.deleteStaff.resource}:${PERMISSIONS.deleteStaff.action} permission.`;
  const [staff, setStaff] = useState<StaffRow[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState<"all" | "active" | "inactive" | "super">("all");
  const [roleFilter, setRoleFilter] = useState("");
  const [departmentFilter, setDepartmentFilter] = useState("");
  const [detailsRole, setDetailsRole] = useState(false);

  // Create / invite modal
  const [createOpen, setCreateOpen] = useState(false);
  const [createRole, setCreateRole] = useState("");
  const [createDept, setCreateDept] = useState("");
  const [createUserId, setCreateUserId] = useState("");
  const [creating, setCreating] = useState(false);
  // The copyable invitation instruction shown when no user id is linked yet.
  const [inviteText, setInviteText] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);

  // Edit modal
  const [editOpen, setEditOpen] = useState(false);
  const [editStaff, setEditStaff] = useState<StaffRow | null>(null);
  const [editRole, setEditRole] = useState("");
  const [editDept, setEditDept] = useState("");
  const [savingEdit, setSavingEdit] = useState(false);

  // Toggle active
  const [togglingId, setTogglingId] = useState<string | null>(null);

  // Delete
  const [deleteStaff, setDeleteStaff] = useState<StaffRow | null>(null);
  const [deleting, setDeleting] = useState(false);

  const fetchStaff = async () => {
    try {
      setIsLoading(true);
      setError(null);
      const { data, error: fetchError } = await supabase
        .from("staff_profiles")
        .select(
          "id, user_id, role, department, last_active, is_active, is_super_admin, created_at, profiles(full_name)"
        )
        .order("created_at", { ascending: false });

      if (fetchError) throw fetchError;
      // supabase-js types a to-one embed as an array; at runtime the joined
      // profile is a single object.
      setStaff((data as unknown as StaffRow[]) || []);
    } catch (err) {
      setError(adminErrorMessage(err, "Failed to load staff"));
    } finally {
      setIsLoading(false);
    }
  };

  useLoaderEffect(() => fetchStaff(), []);

  const openInvite = () => {
    resetCreate();
    setCreateOpen(true);
  };

  const availableRoles = [...new Set(staff.map((s) => s.role))].sort();
  const availableDepartments = [...new Set(staff.map((s) => s.department).filter((d): d is string => Boolean(d)))].sort();
  const isFiltered = Boolean(search.trim() || statusFilter !== "all" || roleFilter || departmentFilter);
  const filteredStaff = filterTeam(staff, search, statusFilter, roleFilter, departmentFilter);
  const clearFilters = () => { setSearch(""); setStatusFilter("all"); setRoleFilter(""); setDepartmentFilter(""); };

  /* Only render a window of rows, but still filter the complete loaded list. */
  const rowWindow = useRowWindow(filteredStaff);

  const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

  const resetCreate = () => {
    setCreateRole("");
    setCreateDept("");
    setCreateUserId("");
    setInviteText(null);
    setCopied(false);
  };

  /**
   * Build the copyable invitation. We cannot see the invitee's account from
   * this client, so the admin gets a self-contained instruction to send: sign
   * up, sign in on the web, then return the account id so the role can link.
   */
  const buildInvite = () => {
    const origin = typeof window !== "undefined" ? window.location.origin : "";
    const role = createRole.replace(/_/g, " ");
    const dept = createDept.trim();
    return [
      `You're invited to join the ChinaSuuq Mission Control as ${role}${
        dept ? ` (${dept})` : ""
      }.`,
      "",
      `1. Register in the ChinaSuuq app if you do not have an account yet.`,
      `2. Share your registered email or phone number privately with the staff administrator for verification.`,
      `3. Once your administrator confirms access, sign in at ${origin}/admin/login.`,
    ].join("\n");
  };

  const checkTarget = async (id?: string | null) => {
    const { data, error } = await supabase.auth.getUser();
    if (error || !data.user || !id) throw new Error("Verify your session and the linked account.");
    if (data.user.id === id) throw new Error("Another administrator must change your own access.");
  };

  const handleInvite = async () => {
    // Path 1 — an auth user id is available: link a real staff_profiles row.
    if (!canDelete || creating || !createRole) return;
    const userId = createUserId.trim();
    if (userId) {
      if (!UUID_RE.test(userId)) {
        toast("error", "That account ID isn’t a valid UUID.");
        return;
      }
      try {
        setCreating(true);
        // One server-side call writes BOTH rows. Writing only staff_profiles
        // left profiles.role='customer', so the invitee could open this admin
        // shell and then be denied by every RLS policy (they all read
        // profiles.role). upsert_staff_member keeps the two in sync atomically
        // and re-checks staff/super_admin authority in the database.
        await checkTarget(userId);
        const { data: linked, error: linkError } = await supabase.rpc("upsert_staff_member", {
          p_user_id: userId,
          p_role: createRole,
          p_department: createDept.trim() || null,
          p_is_active: true,
        });
        if (linkError) throw linkError;
        if (!linked?.ok || linked.user_id !== userId.toLowerCase() || linked.role !== createRole || !linked.is_active) throw new Error("Staff access was not confirmed.");
        toast("success", "Staff member linked — access is live on their next sign-in");
        setCreateOpen(false);
        resetCreate();
        fetchStaff();
      } catch (err) {
        toast(
          "error",
          adminErrorMessage(err, "Failed to link staff account")
        );
      } finally {
        setCreating(false);
      }
      return;
    }

    // Path 2 — no linked account yet: produce the copyable invite, insert nothing.
    setInviteText(buildInvite());
    setCopied(false);
    toast("info", "No account ID given — copy the invitation to send them. Nothing was created yet.");
  };

  const copyInvite = async () => {
    if (!inviteText) return;
    try {
      await navigator.clipboard.writeText(inviteText);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      toast("error", "Couldn’t reach the clipboard — select the text and copy manually.");
    }
  };

  const openEdit = (s: StaffRow) => {
    setEditStaff(s);
    setEditRole(s.role);
    setEditDept(s.department ?? "");
    setEditOpen(true);
  };

  const handleEdit = async () => {
    if (!editStaff || !canDelete || savingEdit) return;
    try {
      setSavingEdit(true);
      // Same reason as invite: role changes must reach profiles.role or the
      // member keeps their old database authority while the UI shows the new one.
      const targetUserId = editStaff.user_id;
      if (!targetUserId) {
        toast("error", "This staff row has no linked account, so its role can't be applied.");
        return;
      }
      await checkTarget(targetUserId);
      const { data: changed, error: updateError } = await supabase.rpc("upsert_staff_member", {
        p_user_id: targetUserId,
        p_role: editRole,
        p_department: editDept.trim() || null,
        p_is_active: editStaff.is_active ?? true,
      });
      if (updateError) throw updateError;
      if (!changed?.ok || changed.user_id !== targetUserId || changed.role !== editRole) throw new Error("Role change was not confirmed.");
      toast("success", "Staff role updated");
      setEditOpen(false);
      fetchStaff();
    } catch (err) {
      toast("error", adminErrorMessage(err, "Failed to update staff"));
    } finally {
      setSavingEdit(false);
    }
  };

  const handleToggleActive = async (s: StaffRow) => {
    if (!canDelete || togglingId || s.is_active) return;
    try {
      setTogglingId(s.id);
      await checkTarget(s.user_id);
      const { data: updated, error: updateError } = await supabase
        .from("staff_profiles")
        .update({ is_active: !s.is_active })
        .eq("id", s.id)
        .eq("is_active", s.is_active)
        .select("id");
      if (updateError) throw updateError;
      // RLS denial returns 204 / 0 rows with NO error — an unchecked toggle would
      // show a deactivated account that the database still treats as active.
      if (!updated || updated.length === 0) {
        throw new Error("The server changed no rows — this staff member's status was not saved.");
      }
      toast("success", `Staff ${s.is_active ? "deactivated" : "activated"}`);
      setStaff((prev) =>
        prev.map((m) => (m.id === s.id ? { ...m, is_active: !m.is_active } : m))
      );
    } catch (err) {
      toast("error", adminErrorMessage(err, "Failed to toggle status"));
    } finally {
      setTogglingId(null);
    }
  };

  const handleDelete = async () => {
    if (!deleteStaff || !canDelete || deleting) return;
    try {
      setDeleting(true);
      // auth_context allows legacy staff profiles with no staff_profiles row.
      // Retain an inactive row so removal also revokes sessions and stays revoked.
      await checkTarget(deleteStaff.user_id);
      const { data, error } = await supabase.from("staff_profiles").update({ is_active: false })
        .eq("id", deleteStaff.id).eq("is_active", true).select("id, is_active").single();
      if (error) throw error;
      if (data?.id !== deleteStaff.id || data.is_active !== false) throw new Error("Access removal was not confirmed.");
      toast("success", "Staff access revoked");
      setDeleteStaff(null);
      setStaff(prev => prev.map(m => m.id === deleteStaff.id ? { ...m, is_active: false } : m));
    } catch (err) {
      toast("error", adminErrorMessage(err, "Failed to revoke access"));
    } finally {
      setDeleting(false);
    }
  };

  const totalStaff = staff.length;
  const activeStaff = staff.filter((s) => s.is_active).length;
  const superAdmins = staff.filter((s) => s.is_super_admin || s.role === "super_admin").length;
  const rolesCovered = new Set(staff.map((s) => s.role)).size;

  return (
    <div className="space-y-6">
      {/* Page header */}
      <PageHeader
        title="Staff & Roles"
        subtitle="Manage your workforce and review the access that connects Mission Control and the mobile app"
        actions={
          <div className="flex flex-wrap items-center gap-2">
          <button onClick={fetchStaff} disabled={isLoading} className="admin-btn-outline"><RefreshCw className={cn("h-4 w-4", isLoading && "animate-spin")} /> Refresh</button>
          <button onClick={openInvite} disabled={!canDelete} title={deleteBlockedReason ?? undefined} className="admin-btn-primary">
            <Plus className="h-4 w-4" />
            Invite Staff
          </button>
          </div>
        }
      />

      {/* RBAC affordance banners (lib/admin/permissions.ts). These gate the UI;
          server RLS still admits any staff/super_admin, so it is an affordance,
          not a security wall. Three states, kept distinct: nothing seeded, the
          grant is missing, or the check itself failed (fail closed). */}
      {!perms.loading && !perms.configured && !perms.checksFailed && (
        <div className="mb-6 flex items-start gap-3 rounded-xl border border-amber-300/60 bg-amber-50 px-4 py-3 text-sm text-amber-800 dark:border-amber-500/30 dark:bg-amber-500/10 dark:text-amber-300">
          <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0" />
          <div>
            <p className="font-semibold">Permissions not configured</p>
            <p className="mt-0.5 text-[13px] leading-relaxed">
              The role/permission tables have no rows yet, so every admin action
              (including staff access changes) is currently allowed. Seed the{" "}
              <span className="font-semibold">permissions</span> table to start
              gating sections.
            </p>
          </div>
        </div>
      )}
      {!perms.loading && perms.configured && !canDelete && (
        <PermissionNotice
          required={`${PERMISSIONS.deleteStaff.resource}:${PERMISSIONS.deleteStaff.action}`}
          className="mb-6"
        />
      )}
      {permissionCheckFailed && (
        <div className="mb-6 flex items-start gap-3 rounded-xl border border-amber-300/60 bg-amber-50 px-4 py-3 text-sm text-amber-800 dark:border-amber-500/30 dark:bg-amber-500/10 dark:text-amber-300">
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
          <div>
            <p className="font-semibold">Couldn’t check your permissions</p>
            <p className="mt-0.5 text-[13px] leading-relaxed">
              {permissionCheckFailureNotice(perms)}
            </p>
            <button onClick={perms.reload} className="admin-btn-outline mt-3 h-8 px-3 text-xs">
              <RefreshCw className="h-3.5 w-3.5" /> Check again
            </button>
          </div>
        </div>
      )}

      {/* Stats */}
      {!isLoading && !error && (
        <PageGrid>
          <StatCard label="Total Staff" value={totalStaff} icon={UserCog} tone="brand" delay={0} />
          <StatCard
            label="Active Members"
            value={activeStaff}
            icon={UserCheck}
            tone="success"
            delay={1}
          />
          <StatCard
            label="Super Admins"
            value={superAdmins}
            icon={ShieldCheck}
            tone="error"
            delay={2}
          />
          <StatCard
            label="Roles Covered"
            value={rolesCovered}
            icon={Layers}
            tone="violet"
            delay={3}
          />
        </PageGrid>
      )}

      {/* Access overview reflects the current caller's loaded permissions, never inferred per-role. */}
      <div className="grid gap-4 xl:grid-cols-[1.15fr_1fr]">
        <section className="rounded-2xl border border-orange-200/80 bg-gradient-to-br from-orange-50 via-white to-white p-5 shadow-sm">
          <div className="flex items-start gap-3">
            <div className="grid h-11 w-11 shrink-0 place-items-center rounded-xl bg-orange-100 text-orange-700"><Shield className="h-5 w-5" /></div>
            <div className="min-w-0 flex-1">
              <p className="text-[11px] font-bold uppercase tracking-wider text-orange-800">Access review</p>
              <h2 className="mt-1 text-lg font-semibold text-dark-900">Your console permissions</h2>
              <p className="mt-1 text-sm text-dark-900/65">{perms.loading ? "Checking your access…" : perms.checksFailed ? "Permission checks could not finish." : perms.isSuperAdmin ? "Signed in with super-admin access." : `Current role: ${roleLabel(perms.role)}`}</p>
            </div>
          </div>
          <div className="mt-4 grid grid-cols-1 gap-2 sm:grid-cols-3">
            {([{ label: "Staff access", key: "deleteStaff" }, { label: "AI settings", key: "aiKeys" }, { label: "Payment confirmation", key: "confirmPayments" }] as const).map(({ label, key }) => (
              <div key={key} className="rounded-xl border border-orange-100 bg-white px-3 py-2.5">
                <p className="text-xs font-medium text-dark-900/70">{label}</p>
                <p className="mt-1 text-sm font-semibold text-dark-900">{perms.loading ? "Checking" : perms.checksFailed && !perms.isSuperAdmin ? "Unverified" : !perms.configured && !perms.isSuperAdmin ? "Not configured" : allowed(perms, key) ? "UI allowed" : "UI restricted"}</p>
              </div>
            ))}
          </div>
          <button type="button" aria-expanded={detailsRole} onClick={() => setDetailsRole(!detailsRole)} className="mt-4 flex min-h-10 items-center gap-2 text-sm font-semibold text-orange-800">Permission details <ChevronRight className={cn("h-4 w-4 transition-transform", detailsRole && "rotate-90")} /></button>
          {detailsRole && <div className="mt-2 rounded-xl bg-white p-3 text-xs leading-relaxed text-dark-900/70">
            <p>{perms.loading || perms.checksFailed ? "No complete grant list is available." : perms.isSuperAdmin ? "Super admins do not need an explicit UI grant list." : perms.configured ? (perms.grants.size ? [...perms.grants].sort().map(roleLabel).join(" · ") : "No explicit grants returned for this role.") : "The permissions table is empty."}</p>
            <p className="mt-2">These are console UI controls, not a per-member permission editor. Backend policies remain unchanged.</p>
          </div>}
        </section>
        <section className="rounded-2xl border border-dark-900/10 bg-white p-5 shadow-sm">
          <div className="flex items-start gap-3">
            <div className="grid h-11 w-11 shrink-0 place-items-center rounded-xl bg-warm-100 text-dark-900"><Smartphone className="h-5 w-5" /></div>
            <div><p className="text-[11px] font-bold uppercase tracking-wider text-dark-900/65">Connected operations</p><h2 className="mt-1 text-lg font-semibold text-dark-900">Web & mobile access</h2></div>
          </div>
          <ul className="mt-4 space-y-2.5 text-sm leading-relaxed text-dark-900/75">
            <li><strong className="text-dark-900">Link an account:</strong> assigns the role to an existing app account; no invitation is emailed automatically.</li>
            <li><strong className="text-dark-900">Revoke access:</strong> disables staff account access, revokes sessions and marks devices revoked.</li>
            <li><strong className="text-dark-900">Restore access:</strong> reactivates the staff record, but does not restore a previously revoked session.</li>
          </ul>
          <p className="mt-4 flex items-start gap-2 rounded-xl bg-warm-100 p-3 text-xs leading-relaxed text-dark-900/70"><Clock className="h-4 w-4 shrink-0" /> Last active is the recorded timestamp, not a live online or device count.</p>
        </section>
      </div>
      <section className="rounded-2xl border border-dark-900/10 bg-white p-4 shadow-sm sm:p-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div><h2 className="text-lg font-semibold text-dark-900">Team directory</h2><p className="mt-1 text-xs text-dark-900/65" aria-live="polite">{isLoading || error ? "Waiting for verified directory" : `${filteredStaff.length} of ${totalStaff} members`}</p></div>
          {isFiltered && <button type="button" onClick={clearFilters} className="admin-btn-outline">Clear filters</button>}
        </div>
        <div className="mt-4 flex flex-wrap gap-2" role="group" aria-label="Filter by access status">
          {([{value: "all", label: "All", count: totalStaff}, {value: "active", label: "Active", count: activeStaff}, {value: "inactive", label: "Inactive", count: totalStaff-activeStaff}, {value: "super", label: "Super admins", count: superAdmins}] as const).map(({value,label,count}) => <button key={value} type="button" aria-pressed={statusFilter===value} onClick={() => setStatusFilter(value)} className={cn("min-h-10 rounded-full border px-3 py-2 text-xs font-semibold transition-colors",statusFilter===value ? "border-orange-300 bg-orange-100 text-orange-900" : "border-dark-900/10 bg-white text-dark-900/70 hover:bg-warm-100")}>{label} <span className="ml-1 tabular-nums">{isLoading || error ? "—" : count}</span></button>)}
        </div>
        <div className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-3">
          <SearchInput value={search} onChange={setSearch} placeholder="Name, role, department or account ID" />
          <select aria-label="Filter by role" className="admin-input" value={roleFilter} onChange={(e)=>setRoleFilter(e.target.value)}><option value="">All roles</option>{availableRoles.map(role=><option key={role} value={role}>{roleLabel(role)}</option>)}</select>
          <select aria-label="Filter by department" className="admin-input" value={departmentFilter} onChange={(e)=>setDepartmentFilter(e.target.value)}><option value="">All departments</option>{availableDepartments.map(dept=><option key={dept} value={dept}>{dept}</option>)}</select>
        </div>
      </section>

      {/* Staff table */}
      <TableShell
        isLoading={isLoading}
        error={error}
        errorRetry={fetchStaff}
        hasData={filteredStaff.length > 0}
        filtered={isFiltered}
        emptyImage={EMPTY_IMAGES.customers}
        emptyTitle="No team members"
        emptySubtitle="Invite your operations, finance and support team."
        emptyAction={
          <button onClick={openInvite} disabled={!canDelete} title={deleteBlockedReason ?? undefined} className="admin-btn-primary">
            <Plus className="h-4 w-4" />
            Invite Staff
          </button>
        }
      >
        <div className="rounded-2xl border border-dark-900/[0.06] bg-white shadow-sm">
          <div className="overflow-x-auto">
            <table data-mobile-rows className="admin-table w-full">
              <thead>
                <tr>
                  <th>Member</th>
                  <th>Role</th>
                  <th>Department</th>
                  <th>Super Admin</th>
                  <th>Status</th>
                  <th>Last active</th>
                  <th className="text-right">Actions</th>
                </tr>
              </thead>
              <tbody>
                {rowWindow.visible.map((member) => (
                  <tr key={member.id}>
                    <td data-label="Member">
                      <p className="font-medium text-dark-900">
                        {member.profiles?.full_name || "Unnamed account"}
                      </p>
                      <p className="text-[11px] text-dark-900/40">
                        {member.user_id ? `user ${member.user_id.slice(0, 8)}` : "no linked user"}
                      </p>
                    </td>
                    <td data-label="Role">
                      <span className="inline-flex rounded-lg bg-warm-100 px-2.5 py-1 text-xs font-semibold text-dark-900">{roleLabel(member.role)}</span>
                    </td>
                    <td data-label="Department">
                      <span className="text-sm text-dark-900/60">
                        {member.department || "—"}
                      </span>
                    </td>
                    <td data-label="Super Admin">
                      {(member.is_super_admin || member.role === "super_admin") ? (
                        <span className="inline-flex items-center gap-1 rounded-full border border-rose-200 bg-rose-50 px-2.5 py-0.5 text-[11px] font-semibold text-rose-700">
                          <ShieldCheck className="h-3.5 w-3.5" />
                          Yes
                        </span>
                      ) : (
                        <span className="text-sm text-dark-900/40">No</span>
                      )}
                    </td>
                    <td data-label="Status">
                      <div className="flex items-center gap-2">
                      <StatusBadge status={member.is_active ? "active" : "inactive"} />
                      <button
                        onClick={() => member.is_active ? setDeleteStaff(member) : handleToggleActive(member)}
                        disabled={!!togglingId || !canDelete || !member.user_id || ((member.is_super_admin || member.role === "super_admin") && !perms.isSuperAdmin)} aria-pressed={member.is_active} title={deleteBlockedReason ?? undefined}
                        aria-label={`Toggle ${member.role} active status`}
                        className={cn(
                          "relative inline-flex h-6 w-11 items-center rounded-full transition-colors disabled:opacity-50",
                          member.is_active ? "bg-emerald-500" : "bg-dark-200"
                        )}
                      >
                        <span
                          className={cn(
                            "inline-block h-4 w-4 transform rounded-full bg-white shadow transition-transform",
                            member.is_active ? "translate-x-6" : "translate-x-1"
                          )}
                        />
                      </button>
                      </div>
                    </td>
                    <td data-label="Last active">
                      <span className="text-sm text-dark-900/75">
                        {member.last_active ? formatDate(member.last_active) : "Not recorded"}
                      </span>
                    </td>
                    <td data-label="Actions">
                      <div className="flex items-center justify-end gap-1">
                        <button
                          onClick={() => openEdit(member)} disabled={!canDelete || !member.user_id || ((member.is_super_admin || member.role === "super_admin") && !perms.isSuperAdmin)} title={deleteBlockedReason ?? undefined}
                          className="rounded-lg p-1.5 text-dark-900/40 transition-all hover:bg-dark-900/5 hover:text-brand-500"
                          aria-label="Edit staff"
                        >
                          <Pencil className="h-4 w-4" />
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <RowWindowBar win={rowWindow} noun="staff members" />
        </div>
      </TableShell>

      {/* Create / Invite Panel */}
      <SidePanel
        open={createOpen}
        onClose={() => setCreateOpen(false)}
        title="Invite a Team Member"
        subtitle="Give someone access by linking their account or sending an invite"
        footer={
          <div className="flex items-center justify-end gap-2">
            <button onClick={() => setCreateOpen(false)} className="admin-btn-ghost">
              Cancel
            </button>
            <button onClick={handleInvite} disabled={creating || !canDelete || !createRole} className="admin-btn-primary">
              {creating && <Loader2 className="h-4 w-4 animate-spin" />}
              {!creating && (createUserId.trim() ? <Link2 className="h-4 w-4" /> : <Mail className="h-4 w-4" />)}
              {createUserId.trim() ? "Create & Link" : "Generate Invite"}
            </button>
          </div>
        }
      >
        <div className="space-y-5">
          <div>
            <label htmlFor="staff-role" className="admin-label">
              Role
            </label>
            <select
              id="staff-role"
              value={createRole}
              onChange={(e) => setCreateRole(e.target.value)}
              className="admin-input"
            >
              <option value="" disabled>Choose a role</option>
              {ROLES.filter(role => role !== "super_admin" || perms.isSuperAdmin).map((role) => (
                <option key={role} value={role}>
                  {role.replace(/_/g, " ")}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label htmlFor="staff-invite-uid" className="admin-label">
              Account ID (optional)
            </label>
            <input
              id="staff-invite-uid"
              value={createUserId}
              onChange={(e) => setCreateUserId(e.target.value)}
              placeholder="Existing auth user UUID"
              className="admin-input font-mono text-xs"
            />
            <p className="mt-1.5 text-[11px] text-dark-900/40">
              If they already have a login, paste their auth user id to create a linked
              staff_profiles row now. The user_id foreign key is enforced server-side, so a
              wrong id is rejected rather than silently saved.
            </p>
          </div>

          <DepartmentField id="staff-create-dept" value={createDept} onChange={setCreateDept} />

          {inviteText ? (
            <div className="rounded-xl border border-dark-900/[0.08] bg-dark-50 p-4 dark:border-white/10 dark:bg-dark-800">
              <div className="mb-2 flex items-center justify-between">
                <p className="text-xs font-semibold text-dark-900">Copyable invitation</p>
                <button onClick={copyInvite} className="admin-btn-outline h-8 px-2.5 text-xs">
                  {copied ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
                  {copied ? "Copied" : "Copy"}
                </button>
              </div>
              <textarea
                readOnly
                value={inviteText}
                rows={9}
                className="admin-input font-mono text-[11px] leading-relaxed"
              />
              <p className="mt-2 text-[11px] text-dark-900/45">
                Nothing was created yet — send this to them, get their account ID back,
                paste it above and press Create &amp; Link.
              </p>
            </div>
          ) : (
            <p className="rounded-xl bg-warm-100 px-4 py-3 text-[12px] leading-relaxed text-dark-900/60 dark:bg-dark-800 dark:text-neutral-400">
              <strong className="font-semibold">Why two options?</strong> There is no
              invitations table and no web sign-up (accounts are created in the mobile app),
              so we can’t provision a login for someone from here. Link an existing account
              ID now, or generate an invitation for them to reply to.
            </p>
          )}
        </div>
      </SidePanel>

      {/* Edit Panel */}
      <SidePanel
        open={editOpen}
        onClose={() => setEditOpen(false)}
        title="Edit Staff Member"
        subtitle={editStaff ? `Updating ${editStaff.role.replace(/_/g, " ")}` : undefined}
        footer={
          <div className="flex items-center justify-end gap-2">
            <button onClick={() => setEditOpen(false)} className="admin-btn-ghost">
              Cancel
            </button>
            <button onClick={handleEdit} disabled={savingEdit || !canDelete} className="admin-btn-primary">
              {savingEdit && <Loader2 className="h-4 w-4 animate-spin" />}
              Save Changes
            </button>
          </div>
        }
      >
        <div className="space-y-5">
          <div>
            <label htmlFor="staff-edit-role" className="admin-label">
              Role
            </label>
            <select
              id="staff-edit-role"
              value={editRole}
              onChange={(e) => setEditRole(e.target.value)}
              className="admin-input"
            >
              {[...new Set([editStaff?.role ?? "", ...ROLES].filter(Boolean))].filter(role => role !== "super_admin" || perms.isSuperAdmin).map((role) => (
                <option key={role} value={role}>
                  {role.replace(/_/g, " ")}
                </option>
              ))}
            </select>
          </div>
          <DepartmentField id="staff-edit-dept" value={editDept} onChange={setEditDept} />
        </div>
      </SidePanel>

      {/* Delete Dialog */}
      <ConfirmDialog
        open={!!deleteStaff}
        title="Revoke staff access?"
        message={`This disables the selected ${deleteStaff?.role.replaceAll("_", " ")} account for Mission Control and mobile session checks. Restoring access may require a new sign-in.`}
        confirmText="Revoke access"
        onCancel={() => setDeleteStaff(null)}
        onConfirm={handleDelete}
        loading={deleting}
        danger
      />
    </div>
  );
}
