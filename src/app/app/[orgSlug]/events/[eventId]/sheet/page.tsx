import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { getTranslations } from "next-intl/server";
import { PageHeader } from "@/components/app-shell/page-header";
import { Alert, EmptyState } from "@/components/ui/feedback";
import Link from "@/components/ui/link";
import { createClient } from "@/lib/supabase/server";
import { loaded } from "@/lib/supabase/loaded";
import { displayName, listPeopleEver } from "@/core/people";
import { uuidSchema } from "@/core/schemas";
import { departmentCover } from "@/core/department-kind";
import { can, getWorkspace, requireModule } from "@/core/tenancy";
import { eventsWorkspace } from "@/modules/events/access";
import { IssuedSheet } from "@/modules/events/components/issued-sheet";
import { sheetMenuState } from "@/modules/events/components/menu-section";
import { SheetHeaderActions } from "@/modules/events/components/sheet-header-actions";
import { isReader, sheetBackHref, sheetViewState } from "@/modules/events/reader-view";
import { guestsToCater, type SheetSnapshot } from "@/modules/events/constants";
import { EventDietaryCheck } from "@/modules/allergens/components/event-dietary-check";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("events");
  return { title: t("sheet.title") };
}

/** An issued function sheet for the team (latest version unless ?v= is given). Printable. */
export default async function EventSheetPage({
  params,
  searchParams,
}: PageProps<"/app/[orgSlug]/events/[eventId]/sheet">) {
  const { orgSlug, eventId } = await params;
  const sp = await searchParams;
  const ws = await getWorkspace(orgSlug);
  requireModule(ws, "events");
  if (!uuidSchema.safeParse(eventId).success) notFound();
  const t = await getTranslations("events");
  const base = `/app/${ws.organisation.slug}/events`;
  const org = ws.organisation.id;
  // Writers can email or save the sheet as a PDF (audited). Readers only read it, from the issued
  // snapshot and the event row: they cannot open the working tables.
  const reader = isReader({
    manager: can(ws, "events.manage"),
    sheets: can(ws, "events.sheets"),
    view: can(ws, "events.view"),
    menu: can(ws, "events.menu"),
    invoices: can(ws, "events.invoices"),
  });
  const supabase = await createClient();
  const [{ data: event }, { data: versions }, people, cover] = await Promise.all([
    loaded(
      supabase
        .from("ev_events")
        .select("id, location_id, title, sheet_version")
        .eq("id", eventId)
        .eq("organisation_id", org)
        .maybeSingle(),
    ),
    loaded(
      supabase
        .from("ev_sheet_versions")
        .select("version, snapshot, change_note, issued_by, issued_at")
        .eq("event_id", eventId)
        .eq("organisation_id", org)
        .order("version", { ascending: false }),
    ),
    listPeopleEver(ws),
    departmentCover(ws),
  ]);
  if (!event) notFound();
  const scoped = eventsWorkspace(ws, cover, event.location_id).ws;
  const writer = can(scoped, "events.manage") || can(scoped, "events.sheets");
  const wanted = Number(sp.v);
  const chosen =
    (Number.isInteger(wanted) ? versions?.find((v) => v.version === wanted) : null) ??
    versions?.[0] ??
    null;
  const latest = versions?.[0]?.version ?? 0;
  const snap = chosen ? (chosen.snapshot as unknown as SheetSnapshot) : null;
  // The menu version recorded on this sheet, as this person may see it (RLS hides withdrawn
  // versions from people without a sheet or menu role).
  const menuRef = snap?.menu ?? null;
  const { data: menuRow } = menuRef
    ? await loaded(
        supabase
          .from("ev_menus")
          .select("id, withdrawn_at")
          .eq("id", menuRef.id)
          .eq("event_id", event.id)
          .eq("organisation_id", org)
          .maybeSingle(),
      )
    : { data: null };
  const sheetPath = `${base}/${event.id}/sheet${chosen && chosen.version !== latest ? `?v=${chosen.version}` : ""}`;

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        back={{
          href: sheetBackHref(base, event.id, reader),
          label: reader ? t("sharedWithYou.title") : event.title,
        }}
        keepBack
        title={t("sheet.title")}
        actions={
          chosen && snap ? (
            <SheetHeaderActions
              writer={writer}
              printLabel={t("print")}
              share={{
                orgSlug: ws.organisation.slug,
                eventId: event.id,
                version: chosen.version,
                sheetPath,
                title: snap.title,
                startsAt: snap.starts_at,
                endsAt: snap.ends_at,
                room: snap.space,
                guests: guestsToCater(snap),
                labels: {
                  email: t("share.email"),
                  pdf: t("share.pdf"),
                },
              }}
            />
          ) : undefined
        }
      />
      {writer && chosen && snap ? (
        // Under the title, not beside it: beside it the words squeezed the title.
        <p id={`share-hint-${event.id}`} className="text-muted-foreground -mt-2 print:hidden">
          {t("share.emailHint")} {t("share.pdfHint")}
        </p>
      ) : null}
      {sp.issued ? (
        <Alert tone="success" className="print:hidden">
          {t("sheet.issuedNow")}
        </Alert>
      ) : null}
      {chosen && chosen.version !== latest ? (
        <Alert tone="warning" className="print:hidden">
          {t("sheet.oldVersion", { version: chosen.version })}{" "}
          <Link className="font-medium underline" href={`${base}/${event.id}/sheet`}>
            {t("sheet.seeLatest", { version: latest })}
          </Link>
        </Alert>
      ) : null}
      {sheetViewState(chosen) === "sheet" && chosen ? (
        <div className="border-border bg-surface rounded-(--radius-box) border p-5 print:border-0 print:p-0">
          <IssuedSheet
            snapshot={snap as SheetSnapshot}
            version={chosen.version}
            issuedAt={chosen.issued_at}
            issuedBy={displayName(people, chosen.issued_by) || null}
            changeNote={chosen.change_note}
            orgSlug={ws.organisation.slug}
            menu={sheetMenuState(menuRef, menuRow)}
          />
        </div>
      ) : (
        <EmptyState title={t("sheet.noneTitle")} body={t("sheet.notIssued")} />
      )}
      {sheetViewState(chosen) === "sheet" &&
      chosen &&
      snap &&
      ws.enabledModules.has("allergens") ? (
        <EventDietaryCheck
          ws={ws}
          lines={snap.dietary}
          action={`${base}/${event.id}/sheet`}
          menuId={typeof sp.allergenMenu === "string" ? sp.allergenMenu : undefined}
          version={chosen.version !== latest ? chosen.version : null}
        />
      ) : null}
    </div>
  );
}
