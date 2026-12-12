"use server";

import { getTranslations } from "next-intl/server";
import { z } from "zod";
import { getWorkspace } from "@/core/tenancy";
import { nowMs } from "@/core/time";
import { actionDetail, getActionItems } from "@/components/action-centre/action-list";
import { HEADER_AREA_ORDER } from "./header-areas";
import type { NeedsYouItem } from "./header-menu-state";
import { itemsForArea, needsYouByArea, type NeedsYouAll, type NeedsYouKey } from "./needs-you";

const KEYS: ReadonlySet<string> = new Set<string>([...HEADER_AREA_ORDER, "regulatory"]);
const Input = z.object({
  orgSlug: z.string().min(1).max(100),
  area: z.custom<NeedsYouKey>((v) => typeof v === "string" && KEYS.has(v)),
});

/**
 * The "Needs you" items for one header dropdown, read when it first opens. It reads the signed-in
 * person's own Action Centre (RLS as the user), so it shows only what they could already see
 * there. `{ ok: false }` when it cannot be loaded, so the menu never says "nothing needs you" by
 * mistake.
 */
export async function loadNeedsYou(
  orgSlug: string,
  area: NeedsYouKey,
): Promise<{ ok: true; items: NeedsYouItem[] } | { ok: false }> {
  const parsed = Input.safeParse({ orgSlug, area });
  if (!parsed.success) return { ok: false };
  const ws = await getWorkspace(parsed.data.orgSlug);
  const [rows, t] = await Promise.all([getActionItems(ws), getTranslations("actionCentre")]);
  if (!rows) return { ok: false };
  const base = `/app/${ws.organisation.slug}`;
  const worded = rows.map((r) => ({
    ...r,
    link: `${base}${r.link}`,
    detail: actionDetail(r, t) ?? "",
  }));
  return { ok: true, items: itemsForArea(worded, parsed.data.area, nowMs()) };
}

/** Every area's "Needs you" and the totals for All pages, from one Action Centre read. */
export async function loadNeedsYouAll(
  orgSlug: string,
): Promise<({ ok: true } & NeedsYouAll) | { ok: false }> {
  const slug = z.string().min(1).max(100).safeParse(orgSlug);
  if (!slug.success) return { ok: false };
  const ws = await getWorkspace(slug.data);
  const [rows, t] = await Promise.all([getActionItems(ws), getTranslations("actionCentre")]);
  if (!rows) return { ok: false };
  const base = `/app/${ws.organisation.slug}`;
  const worded = rows.map((r) => ({
    ...r,
    link: `${base}${r.link}`,
    detail: actionDetail(r, t) ?? "",
  }));
  return { ok: true, ...needsYouByArea(worded, nowMs()) };
}
