export interface DirectoryMember {
  role: string;
  department: string | null;
  is_active: boolean;
  is_super_admin: boolean;
  user_id: string | null;
  profiles: { full_name: string | null } | null;
}

export function roleLabel(role: string) {
  return role.replaceAll("_", " ").replace(/\b\w/g, letter => letter.toUpperCase());
}

export function filterTeam<T extends DirectoryMember>(
  members: T[],
  search: string,
  status: "all" | "active" | "inactive" | "super",
  role: string,
  department: string,
): T[] {
  const query = search.trim().toLowerCase();
  return members.filter(member => {
    if (status === "active" && !member.is_active) return false;
    if (status === "inactive" && member.is_active) return false;
    if (status === "super" && !member.is_super_admin && member.role !== "super_admin") return false;
    if (role && member.role !== role) return false;
    if (department && member.department !== department) return false;
    return !query || [member.role, roleLabel(member.role), member.department, member.profiles?.full_name, member.user_id]
      .some(value => value?.toLowerCase().includes(query));
  });
}
