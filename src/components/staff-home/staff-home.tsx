import { Suspense } from "react";
import { Skeleton } from "@/components/ui/feedback";
import { CustomiseBoard } from "@/components/workspace/customise-board";
import { cardNames, customiseLabels } from "@/components/workspace/customise-labels";
import type { Workspace } from "@/core/tenancy";
import { editableLayout } from "@/core/workspace-customise";
import { getPreference, getTemplate, layoutFor } from "@/core/workspace-prefs";
import { cn } from "@/lib/utils";
import { STAFF_CARD_KEYS, staffCards, staffDefaultLayout, WIDE_STAFF_CARDS } from "./cards";
import { STAFF_CARD_COMPONENTS } from "./staff-cards";

/**
 * The phone-first home for staff (workspace level "staff"): built from cards. By default it shows
 * today's shift with the clock button, what to do now, today's briefing, quick buttons and what is
 * waiting for them; the other cards (next shifts, tasks, requests, checks, procedures, reports)
 * can be added back from Customise. Only cards the person's modules
 * and permissions allow are drawn; their own layout, or the business's template, reorders or
 * hides them (Customise). Every query runs under the person's own RLS.
 */
export async function StaffHome({ ws, greeting }: { ws: Workspace; greeting: React.ReactNode }) {
  const allowed = staffCards(ws);
  const [businessTemplate, pref, labels, names] = await Promise.all([
    getTemplate(ws, "dashboard"),
    getPreference(ws, "dashboard"),
    customiseLabels(),
    cardNames("staffCards", STAFF_CARD_KEYS),
  ]);
  // The business's template, else the minimal phone Today (owner approved board ST1).
  const template = staffDefaultLayout(allowed, businessTemplate);
  const shown = layoutFor(allowed, template, pref);

  return (
    <div className="flex flex-col gap-6">
      {greeting}
      <CustomiseBoard
        orgSlug={ws.organisation.slug}
        surface="dashboard"
        cards={editableLayout(allowed, template, pref)}
        names={names}
        labels={labels}
      >
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 [&>*]:min-w-0">
          {shown.map(({ key }) => {
            const CardBody = STAFF_CARD_COMPONENTS[key];
            return (
              <div
                key={key}
                data-card={key}
                className={cn("empty:hidden", WIDE_STAFF_CARDS.has(key) && "sm:col-span-2")}
              >
                <Suspense fallback={<Skeleton className="h-28 w-full rounded-(--radius-box)" />}>
                  <CardBody ws={ws} />
                </Suspense>
              </div>
            );
          })}
        </div>
      </CustomiseBoard>
    </div>
  );
}
