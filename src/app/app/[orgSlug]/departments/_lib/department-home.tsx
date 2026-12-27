import { Suspense } from "react";
import { getTranslations } from "next-intl/server";
import { PhoneNew } from "@/components/app-shell/phone-new";
import { PageHelp } from "@/components/help/page-help";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/feedback";
import Link from "@/components/ui/link";
import { LinkTabs } from "@/components/ui/link-tabs";
import { TintBox } from "@/components/ui/tint-box";
import { CustomiseBoard } from "@/components/workspace/customise-board";
import { customiseLabels } from "@/components/workspace/customise-labels";
import { departmentCover } from "@/core/department-kind";
import { onlyHomeDepartmentId, type HomeDepartment } from "@/core/home";
import type { Workspace } from "@/core/tenancy";
import { formatLongDate, londonToday, nowMs } from "@/core/time";
import { editableLayout } from "@/core/workspace-customise";
import {
  getPreference,
  getTemplate,
  layoutFor,
  type ResolvedTemplate,
} from "@/core/workspace-prefs";
import { eventsWorkspace } from "@/modules/events/access";
import { TodayRotaPanel, TodayRotaSkeleton } from "@/modules/rota/components/today-rota-panel";
import { loadDeptRotaDay } from "@/modules/rota/dept-day";
import { TodayDiaryPanel, TodayDiarySkeleton } from "@/modules/spa/components/today-diary-panel";
import { loadSpaDay, spaLinkFor } from "@/modules/spa/dept-day";
import { AtProperty } from "./at-property";
import {
  DEPARTMENT_CARD_KEYS,
  departmentCards,
  departmentSurface,
  ownItemsOnly,
  quickButtons,
} from "./cards";
import { hasOwnEquipment, placeFor } from "./data";
import { CardFailed, DepartmentCard, orFailed, type DepartmentRow } from "./department-cards";
import { NeedsAttention } from "./needs-attention";

const NO_TEMPLATE: ResolvedTemplate = { doc: null, mandatoryKeys: [], source: null };

type Props = { ws: Workspace; dept: DepartmentRow };

/**
 * One department's dashboard: the home of someone who runs departments (`atHome`), and the page
 * at /departments/[id]. In order: a short head, today's diary (a spa) or today's rota, the cards
 * for this kind of department, what needs attention, and Customise. This component awaits no
 * database read, so the head is sent at once and every part below loads at the same time on its
 * own: nothing holds up the first panel, and a part that fails says so by itself.
 */
export async function DepartmentHome({
  ws,
  dept,
  departments,
  atHome,
}: {
  ws: Workspace;
  dept: HomeDepartment;
  departments: HomeDepartment[];
  atHome: boolean;
}) {
  const t = await getTranslations("departmentHome");
  const base = `/app/${ws.organisation.slug}`;
  const today = new Date(nowMs());
  const place = dept.location_id ? dept.locationName : t("scope.business");
  const row: DepartmentRow = {
    id: dept.id,
    name: dept.name,
    kind: dept.kind,
    location_id: dept.location_id,
  };
  // Two departments can share a name at different properties; then the property tells them apart.
  const label = (d: HomeDepartment) =>
    d.locationName && departments.some((o) => o.id !== d.id && o.name === d.name)
      ? t("switcher.named", { name: d.name, property: d.locationName })
      : d.name;

  return (
    // Keyed on the department, so a switch starts each part again instead of keeping the old one.
    <div key={dept.id} data-department-home={dept.id} className="flex flex-col gap-5 md:gap-6">
      <header className="flex flex-col gap-4">
        <div className="grid grid-cols-[minmax(0,1fr)_auto] gap-3 max-md:relative lg:flex lg:items-center lg:gap-2">
          <div className="flex min-w-0 flex-1 flex-col gap-1">
            <h1 className="text-[26px] leading-[1.15] font-bold tracking-[-0.02em] break-words lg:text-[32px]">
              {dept.name}
            </h1>
            <p className="text-muted-foreground text-base">
              {[place, formatLongDate(today)].filter(Boolean).join(", ")}
            </p>
          </div>
          <div className="col-span-2 row-start-2 empty:hidden lg:col-auto lg:row-auto">
            <Suspense fallback={<div aria-hidden className="h-11" />}>
              <QuickButtons ws={ws} dept={row} />
            </Suspense>
          </div>
          {atHome ? (
            // The phone's header has no New on its first page. From 768 px the box is not there.
            <div className="flex items-center gap-2 md:contents">
              <PageHelp />
              <div className="md:hidden">
                <Suspense fallback={null}>
                  <PhoneNew ws={ws} />
                </Suspense>
              </div>
            </div>
          ) : (
            <PageHelp />
          )}
        </div>
        {departments.length > 1 ? (
          <LinkTabs
            label={t("switcher.label")}
            tabs={departments.map((d) => ({
              href: atHome ? `${base}?dept=${d.id}` : `${base}/departments/${d.id}`,
              label: label(d),
              active: d.id === dept.id,
            }))}
          />
        ) : null}
      </header>

      <div data-first-panel className="min-w-0 empty:hidden">
        <Suspense fallback={<Skeleton className="h-96 w-full rounded-(--radius-box)" />}>
          <FirstPanel ws={ws} dept={row} />
        </Suspense>
      </div>

      <Suspense fallback={<BoardSkeleton />}>
        <DepartmentBoard ws={ws} dept={row} />
      </Suspense>
    </div>
  );
}

/**
 * Starts the first panel's reads for someone with one department to open, beside the lookup of
 * its name, so the panel never waits for it. The panel then finds them under way (each loader is
 * kept for the request). Their one property is taken as the department's; a business-wide
 * department reads its shifts again. Never fails: the panel says what went wrong.
 */
export function preloadFirstPanel(ws: Workspace): void {
  const id = onlyHomeDepartmentId(ws);
  if (!id) return;
  const day = londonToday(new Date(nowMs()));
  const [property, ...others] = ws.assignedLocationIds;
  if (property && !others.length) loadDeptRotaDay(ws, id, property, day).catch(() => {});
  spaLinkFor(ws, id)
    .then((link) => (link.ok && link.locationId ? loadSpaDay(ws, link.locationId, day) : null))
    .catch(() => {});
}

async function QuickButtons({ ws, dept }: Props) {
  const [t, link] = await Promise.all([
    getTranslations("departmentHome"),
    // An unread link leaves the spa's buttons out; the first panel says what went wrong.
    spaLinkFor(ws, dept.id).catch(() => ({ ok: false }) as const),
  ]);
  const spa = link.ok && link.locationId !== null;
  // Booking an event belongs to those who run events at this property, not to every holder of the key.
  const who =
    dept.kind === "events" && !spa
      ? eventsWorkspace(ws, await departmentCover(ws), dept.location_id).ws
      : ws;
  const buttons = quickButtons(dept.kind, who, dept.id, londonToday(new Date(nowMs())), spa);
  if (buttons.length === 0) return null;
  return (
    <AtProperty
      ws={ws}
      deptId={dept.id}
      locationId={dept.location_id ?? (link.ok ? link.locationId : null)}
    >
      <nav aria-label={t("buttons.label")} className="flex flex-wrap gap-2">
        {buttons.map((b, i) => (
          <Button key={b.key} asChild variant={i === 0 ? undefined : "secondary"}>
            <Link href={`/app/${ws.organisation.slug}${b.path}`}>
              {t(`buttons.${b.key}` as never)}
            </Link>
          </Button>
        ))}
      </nav>
    </AtProperty>
  );
}

/**
 * The diary for a department that runs a spa, the rota for every other. If it cannot be told
 * which, the panel says so: a spa is never shown a rota in place of its diary.
 */
async function FirstPanel({ ws, dept }: Props) {
  const t = await getTranslations("departmentHome");
  const day = londonToday(new Date(nowMs()));
  return orFailed(t("firstPanel"), async () => {
    // Read beside the link: a rota needs it now, and a spa's "On shift" card shares it.
    const rota = loadDeptRotaDay(ws, dept.id, dept.location_id, day);
    rota.catch(() => {});
    const link = await spaLinkFor(ws, dept.id);
    if (!link.ok) return <CardFailed title={t("firstPanel")} />;
    const { locationId } = link;
    return (
      <AtProperty ws={ws} deptId={dept.id} locationId={dept.location_id ?? locationId}>
        {locationId ? (
          <Suspense fallback={<TodayDiarySkeleton />}>
            <Part title={t("firstPanel")}>
              {async () =>
                (await loadSpaDay(ws, locationId, day)).error === "hidden" ? (
                  <PanelHidden body={t("panelHidden.diary")} />
                ) : (
                  TodayDiaryPanel({ ws, dept, locationId })
                )
              }
            </Part>
          </Suspense>
        ) : (
          <Suspense fallback={<TodayRotaSkeleton />}>
            <Part title={t("firstPanel")}>
              {async () =>
                (await rota).error === "hidden" ? (
                  <PanelHidden body={t("panelHidden.rota")} />
                ) : (
                  TodayRotaPanel({ ws, dept })
                )
              }
            </Part>
          </Suspense>
        )}
      </AtProperty>
    );
  });
}

/** Said in the panel's place when the person may not see it, so the page never starts blank. */
async function PanelHidden({ body }: { body: string }) {
  const t = await getTranslations("departmentHome");
  return (
    <TintBox heading="h2" title={t("firstPanel")} tone="peach">
      <p className="border-border text-muted-foreground border-t px-5 py-2.5">{body}</p>
    </TintBox>
  );
}

/** A panel run on its own, so an error in it stays in it. */
async function Part({
  title,
  children,
}: {
  title: string;
  children: () => Promise<React.ReactNode>;
}) {
  return orFailed(title, children);
}

/** The kind's cards in the person's order, then "Needs attention", then Customise. */
async function DepartmentBoard({ ws, dept }: Props) {
  const surface = departmentSurface(dept.kind);
  const [t, link, template, pref, labels, equipment] = await Promise.all([
    getTranslations("departmentHome"),
    spaLinkFor(ws, dept.id).catch(() => ({ ok: false }) as const),
    // A layout is a convenience: without it the cards keep their default order.
    getTemplate(ws, surface).catch(() => NO_TEMPLATE),
    getPreference(ws, surface).catch(() => null),
    customiseLabels(),
    dept.kind === "kitchen" ? true : hasOwnEquipment(ws, dept.id),
  ]);
  const spaLocationId = link.ok ? link.locationId : null;
  const place = await placeFor(ws, dept, spaLocationId).catch(() => null);
  const allowed = departmentCards(dept.kind, ws, spaLocationId !== null, equipment);
  const names: Record<string, string> = Object.fromEntries(
    DEPARTMENT_CARD_KEYS.map((k) => [k, t(`cards.${k}`)]),
  );
  // The editor names tasks and issues the way the cards do ("Your tasks" for own items only).
  if (ownItemsOnly("tasks", ws)) names.tasks = t("cards.tasksOwn");
  if (ownItemsOnly("issues", ws)) names.issues = t("cards.issuesOwn");
  const shown = layoutFor(allowed, template, pref);
  const day = londonToday(new Date(nowMs()));
  const base = `/app/${ws.organisation.slug}`;

  return (
    <CustomiseBoard
      orgSlug={ws.organisation.slug}
      surface={surface}
      cards={editableLayout(allowed, template, pref)}
      names={names}
      labels={labels}
      placement="bottom"
    >
      {place === null ? (
        <CardFailed title={t("cardsTitle")} />
      ) : shown.length === 0 ? (
        <p className="text-muted-foreground text-sm">{t("noCards")}</p>
      ) : (
        <AtProperty ws={ws} deptId={dept.id} locationId={dept.location_id ?? spaLocationId}>
          <div className="box-tones grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-3 [&>*]:min-w-0">
            {shown.map(({ key }) => (
              <div key={key} data-card={key} className="empty:hidden">
                <Suspense fallback={<Skeleton className="h-44 w-full rounded-(--radius-box)" />}>
                  <DepartmentCard
                    card={key}
                    ws={ws}
                    dept={dept}
                    place={place}
                    spaLocationId={spaLocationId}
                    day={day}
                  />
                </Suspense>
              </div>
            ))}
          </div>
        </AtProperty>
      )}
      <NeedsAttention
        actionsUrl={`${base}/actions`}
        words={{
          title: t("needs.title"),
          intro: t("needs.intro"),
          loading: t("needs.loading"),
          failed: t("needs.failed"),
          tryAgain: t("tryAgain"),
          tryingAgain: t("tryingAgain"),
          empty: t("needs.empty"),
          seeAll: t("needs.seeAll"),
          // Raw: the browser fills in {count}.
          count: t.raw("needs.count") as string,
        }}
      />
    </CustomiseBoard>
  );
}

function BoardSkeleton() {
  return (
    <div aria-hidden className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-3">
      {[0, 1, 2, 3].map((i) => (
        <Skeleton key={i} className="h-44 w-full rounded-(--radius-box)" />
      ))}
    </div>
  );
}
