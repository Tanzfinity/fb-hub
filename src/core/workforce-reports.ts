import { workspaceCovers } from "@/core/department-limits";
import { can, type Workspace } from "@/core/tenancy";

/** Which workforce reports this person may see (each is also enforced in SQL / RLS). */
export function workforceReportAccess(ws: Workspace) {
  const m = ws.enabledModules;
  const access = {
    attendance: m.has("time_attendance") && can(ws, "time.manage"),
    pay: m.has("hr_pay") && can(ws, "pay.manage"),
    rotaChanges: m.has("rota") && can(ws, "audit.view"),
    downloads:
      (m.has("rota") || m.has("time_attendance") || m.has("hr_pay")) && can(ws, "audit.view"),
    leave: m.has("rota") && can(ws, "rota.manage"),
    training: m.has("rota") && can(ws, "rota.manage"),
    people: m.has("staff") && can(ws, "staff.view"),
    leavers: m.has("staff") && can(ws, "staff.view") && can(ws, "locations.access_all"),
  };
  return { ...access, any: Object.values(access).some(Boolean) };
}

/**
 * Attendance and overtime list everybody at a property, so they belong to whoever runs all of it
 * (private.require_time_manager); asking for them as a department's manager is refused.
 */
export function attendanceAt(ws: Workspace, locationId: string) {
  return (
    workforceReportAccess(ws).attendance &&
    workspaceCovers(ws, "whole_property", locationId) === true
  );
}
