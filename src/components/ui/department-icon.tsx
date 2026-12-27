/**
 * One line icon for each kind of department (approved pictures, 27/12/2026), on the rota's
 * department rows and filter pills. The department's name is always beside it.
 */
const PATHS = {
  glass: "M4 5h16l-8 9zM12 14v6M8 20h8M7 8.5h10",
  calendar:
    "M6 5h12a2.5 2.5 0 0 1 2.5 2.5V18a2.5 2.5 0 0 1-2.5 2.5H6A2.5 2.5 0 0 1 3.5 18V7.5A2.5 2.5 0 0 1 6 5zM3.5 10h17M8 3v4M16 3v4M14 14.5h2.5",
  spray:
    "M9 10h6a2 2 0 0 1 2 2v9H7v-9a2 2 0 0 1 2-2zM10 10V6.5h4V10M10 6.5V4h6.5L18 6.5M3.5 4.5v.1M3.5 8v.1M6 6.2v.1M7 15h10",
  pot: "M5 10h14v7.5a2.5 2.5 0 0 1-2.5 2.5h-9A2.5 2.5 0 0 1 5 17.5zM3 10h18M2.5 13.5H5M19 13.5h2.5M7 10c.3-2.7 2.2-4 5-4s4.7 1.3 5 4M12 6V4",
  spanner:
    "M14.8 6.2a4.6 4.6 0 0 1 5.2-1.4l-2.8 2.8.3 2 2 .3L22 7.3a4.6 4.6 0 0 1-6.2 5.5l-7.3 7.4a2.3 2.3 0 0 1-3.3-3.3l7.4-7.4a4.6 4.6 0 0 1 2.2-3.3z",
  bell: "M4 17a8 8 0 0 1 16 0zM2.5 20h19M12 9V6M10 6h4",
  plate:
    "M20 12a6.5 6.5 0 1 1-13 0 6.5 6.5 0 0 1 13 0zM16.3 12a2.8 2.8 0 1 1-5.6 0 2.8 2.8 0 0 1 5.6 0zM4 4v5M4 20v-7.5M2.3 4v3.5A1.7 1.7 0 0 0 4 9.2a1.7 1.7 0 0 0 1.7-1.7V4M22 4v16",
  flower:
    "M12 4.5c3 2.8 4.3 6 4 9 1.2-1.3 2.9-2.1 5-2.2-.2 5.2-3.6 8.7-9 8.7s-8.8-3.5-9-8.7c2.1.1 3.8.9 5 2.2-.3-3 1-6.2 4-9zM12 20c-2.5-1.5-4-3.7-4-6.5M12 20c2.5-1.5 4-3.7 4-6.5",
  people:
    "M9 11a3.5 3.5 0 1 0 0-7 3.5 3.5 0 0 0 0 7zM2.5 20c0-3.6 2.9-6 6.5-6s6.5 2.4 6.5 6M16 4.5a3.5 3.5 0 0 1 0 6.5M18 14.5c2.2.8 3.5 2.8 3.5 5.5",
} as const;
export type DepartmentIconName = keyof typeof PATHS;

const KINDS = new Map<string, DepartmentIconName>([
  ["bar", "glass"],
  ["events", "calendar"],
  ["housekeeping", "spray"],
  ["kitchen", "pot"],
  ["maintenance", "spanner"],
  ["reception", "bell"],
  ["foh", "plate"],
]);

/** `spa` comes from `spa_settings.department_id`, never from a department's name. */
export const departmentIcon = (kind: string, spa: boolean): DepartmentIconName =>
  spa ? "flower" : (KINDS.get(kind) ?? "people");

export function DepartmentIcon({
  kind,
  spa,
  className,
}: {
  kind: string;
  spa: boolean;
  className?: string;
}) {
  const name = departmentIcon(kind, spa);
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      data-icon={name}
      className={className}
    >
      <path d={PATHS[name]} />
    </svg>
  );
}
