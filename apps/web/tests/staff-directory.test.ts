import { describe, expect, it } from "vitest";
import { filterTeam, roleLabel } from "@/lib/admin/staff-directory";

const team = [
  { id: "a", role: "warehouse_manager", department: "Logistics", is_active: true, is_super_admin: false, user_id: "abcd-1234", profiles: { full_name: "Amina" } },
  { id: "b", role: "support_agent", department: "Support", is_active: false, is_super_admin: false, user_id: null, profiles: null },
  { id: "c", role: "super_admin", department: null, is_active: true, is_super_admin: false, user_id: "xyz", profiles: { full_name: "Bashir" } },
  { id: "d", role: "content_manager", department: "Support", is_active: true, is_super_admin: true, user_id: "zxc", profiles: null },
];
describe("staff directory filters", () => {
  it("combines status, role, department and normalized search", () => {
    expect(filterTeam(team," WAREHOUSE manager ","active","warehouse_manager","Logistics").map(s=>s.id)).toEqual(["a"]);
    expect(filterTeam(team,"warehouse","inactive","","")).toEqual([]);
  });
  it("accepts names and linked account ids", () => {
    expect(filterTeam(team,"amina","all","","").map(s=>s.id)).toEqual(["a"]);
    expect(filterTeam(team,"1234","all","","").map(s=>s.id)).toEqual(["a"]);
  });
  it("distinguishes inactive from super-admin and supports legacy flag mismatches", () => {
    expect(filterTeam(team,"","inactive","","").map(s=>s.id)).toEqual(["b"]);
    expect(filterTeam(team,"","super","","").map(s=>s.id)).toEqual(["c","d"]);
  });
  it("reset returns all records and blank names don't throw", () => {
    expect(filterTeam(team,"","all","","")).toEqual(team);
    expect(filterTeam(team,"missing","all","","")).toEqual([]);
    expect(roleLabel("quality_inspector")).toEqual("Quality Inspector");
  });
});
