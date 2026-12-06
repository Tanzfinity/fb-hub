/** Icons for Action Centre item kinds. Shared by server lists and the overview's client list. */
import { createElement } from "react";
import {
  AlertTriangle,
  BookOpenCheck,
  CalendarClock,
  CalendarHeart,
  ClipboardCheck,
  ClipboardList,
  ClipboardSignature,
  Clock4,
  FileCheck2,
  Hand,
  ListChecks,
  Megaphone,
  MessagesSquare,
  Repeat,
  ShieldAlert,
  SprayCan,
  SquareCheckBig,
  Thermometer,
  Timer,
  TriangleAlert,
  UserX,
  UtensilsCrossed,
  Wrench,
  Hammer,
  BadgeAlert,
  Package,
  PartyPopper,
  type LucideIcon,
  type LucideProps,
} from "lucide-react";

const ICONS: Record<string, LucideIcon> = {
  checklist_overdue: ClipboardCheck,
  corrective_action: AlertTriangle,
  sop_acknowledgement: BookOpenCheck,
  sop_review: FileCheck2,
  task_overdue: SquareCheckBig,
  handover_unacknowledged: MessagesSquare,
  incident_open: TriangleAlert,
  briefing_unread: Megaphone,
  allergen_review: ShieldAlert,
  allergen_unapproved: UtensilsCrossed,
  allergen_unread: BookOpenCheck,
  cleaning_missed: SprayCan,
  temperature_missing: Thermometer,
  checklist_countersign: ClipboardSignature,
  clock_in_missing: UserX,
  open_shift_soon: CalendarClock,
  leave_pending: CalendarHeart,
  claim_pending: Hand,
  swap_pending: Repeat,
  availability_pending: Clock4,
  timesheets_to_approve: Timer,
  maintenance_urgent: Wrench,
  maintenance_overdue: Wrench,
  maintenance_mine: Wrench,
  service_due: Hammer,
  warranty_expiring: BadgeAlert,
  audit_approval: ClipboardCheck,
  audit_action_overdue: ListChecks,
  audit_action_mine: ListChecks,
  audit_due: ClipboardList,
  stock_low: Package,
  stocktake_approval: ClipboardCheck,
  stocktake_open: ClipboardList,
  event_numbers_due: PartyPopper,
  event_sheet_unissued: PartyPopper,
  event_task_mine: PartyPopper,
};

/** The icon for an item kind (a generic list icon for unknown kinds). */
export function actionIcon(kind: string): LucideIcon {
  return ICONS[kind] ?? ListChecks;
}

/** The icon for an item kind, as an element (decorative: pair it with text). */
export function ActionIcon({ kind, ...props }: { kind: string } & LucideProps) {
  return createElement(actionIcon(kind), props);
}
