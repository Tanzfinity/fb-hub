"use server";

import { z } from "zod";
import type { ActionResult } from "@/core/action-result";
import { ActionError, invalidInput, runAction, throwDbError } from "@/core/server-action";
import { addDays } from "@/core/time";
import { parsePounds, STREAMS } from "@/modules/rota/takings";

/**
 * Typed takings for a week at one site. Only boxes the page showed are sent (a day a
 * connected system supplied has no boxes); takings_save() checks permission, site
 * access, dates and system figures again in the database.
 */

const TAKINGS = {
  namespace: "takings",
  module: "rota" as const,
  permissions: ["takings.manage" as const],
};
const DATE = /^\d{4}-\d{2}-\d{2}$/;
const isMonday = (d: string) => new Date(`${d}T12:00:00Z`).getUTCDay() === 1;
const text = (v: FormDataEntryValue | null) =>
  v === null || String(v).trim() === "" ? null : String(v).trim();

export async function saveTakings(_: ActionResult, fd: FormData) {
  return runAction(fd, TAKINGS, async ({ ws, supabase, t }) => {
    const base = z
      .object({ locationId: z.uuid(), week: z.string().regex(DATE).refine(isMonday) })
      .safeParse({ locationId: fd.get("locationId"), week: fd.get("week") });
    if (!base.success) return invalidInput();
    const { locationId, week } = base.data;

    const saves = [];
    for (let i = 0; i < 7; i++) {
      const day = addDays(week, i);
      for (const stream of STREAMS) {
        const key = `${day}_${stream}`;
        if (!fd.has(`net_${key}`)) continue;
        const net = parsePounds(text(fd.get(`net_${key}`)));
        if (net === undefined) throw new ActionError(t("errors.amount"));
        const coversRaw = text(fd.get(`covers_${key}`));
        const covers = coversRaw === null ? null : Number(coversRaw);
        if (covers !== null && (!Number.isInteger(covers) || covers < 0 || covers > 100000))
          throw new ActionError(t("errors.covers"));
        const note = text(fd.get(`note_${key}`));
        if (note && note.length > 200) throw new ActionError(t("errors.note"));
        if (net === null && (covers !== null || note)) throw new ActionError(t("errors.needSales"));
        // Nothing typed and nothing there before: no call.
        if (net === null && fd.get(`had_${key}`) !== "1") continue;
        saves.push({ day, stream, net, covers, note });
      }
    }
    // One at a time, in day order, so a refusal names the first day that failed.
    for (const s of saves) {
      const { error } = await supabase.rpc("takings_save", {
        p_org: ws.organisation.id,
        p_location: locationId,
        p_day: s.day,
        p_stream: s.stream,
        p_net_pence: s.net,
        p_covers: s.covers,
        p_note: s.note,
      });
      if (error) await throwDbError(error);
    }
    return { message: t("saved") };
  });
}
