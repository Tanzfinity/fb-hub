import { Suspense } from "react";
import { Skeleton } from "@/components/ui/feedback";
import { PHONE_SIDE } from "@/components/app-shell/phone-first-page";
import { CustomiseBoard } from "@/components/workspace/customise-board";
import { cardNames, customiseLabels } from "@/components/workspace/customise-labels";
import type { Workspace } from "@/core/tenancy";
import { editableLayout } from "@/core/workspace-customise";
import { getPreference, getTemplate, layoutFor } from "@/core/workspace-prefs";
import { cn } from "@/lib/utils";
import { STAFF_CARD_KEYS, staffCards, staffDefaultLayout, WIDE_STAFF_CARDS } from "./cards";
import { PHONE_REPLACED, StaffPhoneDay, StaffPhoneTiles } from "./phone-today";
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
    // On a phone the tiles' light lies behind everything here, so it needs its own layer.
    <div className="flex flex-col gap-6 max-md:relative max-md:isolate max-md:gap-4">
      {/* A phone's header says Today, with the property and the person's initials. */}
      <div className="max-md:hidden">{greeting}</div>
      <StaffPhoneTiles ws={ws} />
      <div className={cn("flex flex-col gap-4", PHONE_SIDE)}>
        <StaffPhoneDay ws={ws} shown={shown.map((c) => c.key)} />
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
                  className={cn(
                    "empty:hidden",
                    WIDE_STAFF_CARDS.has(key) && "sm:col-span-2",
                    PHONE_REPLACED.has(key) && "max-md:hidden",
                  )}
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
    </div>
  );
}
