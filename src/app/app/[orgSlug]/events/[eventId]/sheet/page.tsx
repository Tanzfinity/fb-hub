import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { getTranslations } from "next-intl/server";
import { PageHeader } from "@/components/app-shell/page-header";
import { Card, CardContent } from "@/components/ui/card";
import { Alert, EmptyState } from "@/components/ui/feedback";
import Link from "@/components/ui/link";
import { createClient } from "@/lib/supabase/server";
import { displayName, listPeople } from "@/core/people";
import { uuidSchema } from "@/core/schemas";
import { getWorkspace, requireModule } from "@/core/tenancy";
import { FileText } from "lucide-react";
import { IssuedSheet } from "@/modules/events/components/issued-sheet";
import { PrintButton } from "@/modules/events/components/print-button";
import type { SheetSnapshot } from "@/modules/events/constants";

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
  const supabase = await createClient();
  const [{ data: event }, { data: versions }, people] = await Promise.all([
    supabase
      .from("ev_events")
      .select("id, title, sheet_version")
      .eq("id", eventId)
      .eq("organisation_id", org)
      .maybeSingle(),
    supabase
      .from("ev_sheet_versions")
      .select("version, snapshot, change_note, issued_by, issued_at")
      .eq("event_id", eventId)
      .eq("organisation_id", org)
      .order("version", { ascending: false }),
    listPeople(ws),
  ]);
  if (!event) notFound();
  const wanted = Number(sp.v);
  const chosen =
    (Number.isInteger(wanted) ? versions?.find((v) => v.version === wanted) : null) ??
    versions?.[0] ??
    null;
  const latest = versions?.[0]?.version ?? 0;

  return (
    <div className="mx-auto flex w-full max-w-3xl flex-col gap-6">
      <PageHeader
        back={{ href: `${base}/${event.id}`, label: event.title }}
        title={t("sheet.title")}
        actions={chosen ? <PrintButton label={t("print")} /> : undefined}
      />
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
      {chosen ? (
        <Card className="print:border-0 print:shadow-none">
          <CardContent className="pt-6 print:p-0">
            <IssuedSheet
              snapshot={chosen.snapshot as unknown as SheetSnapshot}
              version={chosen.version}
              issuedAt={chosen.issued_at}
              issuedBy={displayName(people, chosen.issued_by) || null}
              changeNote={chosen.change_note}
            />
          </CardContent>
        </Card>
      ) : (
        <EmptyState icon={FileText} title={t("sheet.noneTitle")} body={t("sheet.notIssued")} />
      )}
    </div>
  );
}
