import { itemLink } from "@/core/action-centre";
import { formatDateTime } from "@/core/time";
import { unwrap, type ToolContext, type ToolOutput } from "./registry";

/**
 * Reading the Action Centre for the AI Core: shared by `action_centre_items` (every kind) and
 * the module "needs attention" tools (one module's kinds, ./attention.ts). The Action Centre
 * function has already applied each kind's module, permission and property rules for the
 * person; this adds the property filter, leaves snoozed items out, sorts, and masks the items
 * that name people.
 */

export type ActionRow = {
  kind: string;
  severity: number;
  title: string;
  detail: string;
  due_at: string | null;
  link: string;
  ref_id: string;
  location_id: string | null;
  snoozed_until: string | null;
};

/**
 * Action Centre kinds whose title or detail names a person or can describe someone's health
 * or an injury: incidents (any kind, accidents and guest illness included), leave, missed
 * clock-ins, claims, swaps, availability, timesheets, certificates and new starters' check-ins. Their title and detail
 * are never passed on; the item is shown by its kind only (aiCore.maskedItems.<kind>).
 * Other titles (tasks, corrective actions, events, maintenance) are free text that can name
 * people, so tools that pass them on are labelled personal.
 */
export const MASKED_ACTION_KINDS: ReadonlySet<string> = new Set([
  "incident_open",
  "certificate_expiring",
  "qualification_missing",
  "qualification_expired",
  "clock_in_missing",
  "leave_pending",
  "claim_pending",
  "swap_pending",
  "availability_pending",
  "timesheets_to_approve",
  "new_starter_checkin",
  "starter_papers_unchecked",
  "letter_to_sign",
  "six_months_soon",
  "one_to_one_due",
]);

/**
 * Kinds that come from a company's accounting software. Xero's terms don't allow its data to be used for AI, so nothing of it is
 * ever read to the assistant, not even how many there are. Every AI feature that reads the Action Centre leaves these out first.
 */
export const NOT_FOR_AI_KINDS: ReadonlySet<string> = new Set([
  "accounts_sign_in",
  "bill_in_accounts",
]);

/**
 * The person's open Action Centre items, optionally only the given kinds and one property
 * (items with no property, business-wide ones, are kept). At most 10 items are returned, most
 * urgent first; the counts cover all of them.
 */
export async function readActionItems(
  ctx: ToolContext,
  loc: string | null | undefined,
  kinds?: ReadonlySet<string>,
): Promise<ToolOutput> {
  // action_centre(): the Action Centre as the person sees it (raised priority, snoozes).
  const rows = unwrap(
    await ctx.db.rpc("action_centre", { p_org: ctx.scope.organisationId }),
  ) as unknown as ActionRow[];
  const now = Date.now();
  const items = rows
    .filter((i) => !NOT_FOR_AI_KINDS.has(i.kind))
    .filter((i) => !kinds || kinds.has(i.kind))
    .filter((i) => !loc || !i.location_id || i.location_id === loc)
    .filter((i) => !i.snoozed_until || Date.parse(i.snoozed_until) <= now)
    .sort(
      (a, b) =>
        a.severity - b.severity ||
        (a.due_at ?? "").localeCompare(b.due_at ?? "") ||
        a.kind.localeCompare(b.kind) ||
        a.ref_id.localeCompare(b.ref_id),
    );
  return {
    data: {
      open_items: items.length,
      urgent_items: items.filter((i) => i.severity === 1).length,
      items: items.slice(0, 10).map((i) => {
        const masked = MASKED_ACTION_KINDS.has(i.kind);
        return {
          kind: i.kind,
          severity: i.severity,
          title: masked ? null : i.title,
          detail: masked ? null : i.detail,
          masked,
          due: i.due_at ? formatDateTime(i.due_at) : null,
          link: itemLink(i),
        };
      }),
    },
    sources: [
      {
        kind: "function",
        name: "action_items",
        period: { from: ctx.scope.today, to: ctx.scope.today },
        locationId: loc ?? null,
        rows: items.length,
        path: "/actions",
      },
    ],
  };
}
