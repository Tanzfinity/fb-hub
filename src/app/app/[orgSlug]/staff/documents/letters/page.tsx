import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import { MfaRequired } from "@/components/mfa/mfa-required";
import { Button } from "@/components/ui/button";
import { Alert, EmptyState } from "@/components/ui/feedback";
import Link from "@/components/ui/link";
import { ListRow, ListRows, type RowStatus } from "@/components/ui/list-row";
import { formatDate } from "@/core/time";
import { createClient } from "@/lib/supabase/server";
import { getHrWorkspace } from "@/modules/hr/access";
import { HrDocumentsHeader } from "@/modules/hr/components/hr-documents-header";
import type { LetterRow, Unsigned } from "@/modules/hr/letters/types";
import { twoStepOk } from "@/core/two-step";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("hr.letters");
  return { title: t("title") };
}

/** Who still needs a contract, what waits for a signature, drafts, and what is done. */
export default async function LettersPage({
  params,
}: PageProps<"/app/[orgSlug]/staff/documents/letters">) {
  const { orgSlug } = await params;
  const ws = await getHrWorkspace(orgSlug);
  const t = await getTranslations("hr.letters");
  const tc = await getTranslations("common");
  const base = `/app/${ws.organisation.slug}/staff/documents/letters`;
  const verified = twoStepOk(ws);
  const header = (
    <HrDocumentsHeader
      ws={ws}
      page="letters"
      title={t("title")}
      description={t("description")}
      actions={
        verified ? (
          <Button asChild>
            <Link href={`${base}/new`}>{t("new")}</Link>
          </Button>
        ) : undefined
      }
    />
  );
  if (!verified)
    return (
      <div className="flex flex-col gap-6">
        {header}
        <MfaRequired next={base} />
      </div>
    );
  const supabase = await createClient();
  const [list, unsigned] = await Promise.all([
    supabase.rpc("hr_letters_list", { p_org: ws.organisation.id }),
    supabase.rpc("hr_unsigned", { p_org: ws.organisation.id }),
  ]);
  if (list.error || unsigned.error)
    return (
      <div className="flex flex-col gap-6">
        {header}
        <Alert tone="danger">{t("failed")}</Alert>
      </div>
    );
  const letters = (list.data ?? []) as unknown as LetterRow[];
  const without = ((unsigned.data ?? []) as unknown as Unsigned[]).filter((p) => !p.waiting);
  const sent = letters.filter((l) => l.state === "sent");
  const drafts = letters.filter((l) => l.state === "draft");
  const done = letters.filter((l) => !["sent", "draft"].includes(l.state));

  const row = (l: LetterRow, meta: string, status?: RowStatus) => (
    <ListRow
      key={l.id}
      href={`${base}/${l.id}`}
      title={l.name}
      meta={`${t(`kinds.${l.kind}`)} · ${meta}`}
      status={status}
      word={tc("openRow")}
      linkProps={{ prefetch: false }}
      fullTitle
      phoneFit
    />
  );
  return (
    <div className="flex flex-col gap-6">
      {header}
      {sent.length ? (
        <ListRows title={t("waiting")} count={sent.length}>
          {sent.map((l) =>
            row(
              l,
              t("sentOn", { date: formatDate(l.sent_at) }),
              l.asked
                ? { label: t("asked"), tone: "danger" }
                : { label: l.opened ? t("opened") : t("notOpened"), tone: "neutral" },
            ),
          )}
        </ListRows>
      ) : null}
      {drafts.length ? (
        <ListRows title={t("drafts")} count={drafts.length} tone="cream">
          {drafts.map((l) => row(l, t("changedOn", { date: formatDate(l.updated_at) })))}
        </ListRows>
      ) : null}
      <ListRows
        title={t("without")}
        count={without.length}
        tone="mauve"
        description={without.length ? t("withoutHint") : undefined}
      >
        {without.length ? (
          without.map((p) => (
            <ListRow
              key={p.membership_id}
              href={`${base}/new?person=${p.membership_id}&kind=contract`}
              title={p.name}
              meta={p.starts_on ? t("startsOn", { date: formatDate(p.starts_on) }) : t("noDate")}
              word={t("write")}
              fullTitle
            />
          ))
        ) : (
          <EmptyState title={t("withoutNone")} />
        )}
      </ListRows>
      {done.length ? (
        <ListRows title={t("done")} count={done.length} tone="cream">
          {done.map((l) =>
            row(
              l,
              l.signed_at
                ? t("signedOn", { date: formatDate(l.signed_at) })
                : t("sentOn", { date: formatDate(l.sent_at) }),
              l.state === "signed"
                ? { label: t("states.signed"), tone: "success" }
                : l.state === "refused"
                  ? { label: t("states.refused"), tone: "danger" }
                  : { label: t("states.replaced"), tone: "neutral" },
            ),
          )}
        </ListRows>
      ) : null}
    </div>
  );
}
