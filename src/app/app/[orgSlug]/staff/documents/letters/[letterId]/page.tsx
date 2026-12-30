import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { getTranslations } from "next-intl/server";
import { z } from "zod";
import { PageHeader } from "@/components/app-shell/page-header";
import { ActionForm } from "@/components/forms/action-form";
import { RowPanel } from "@/components/forms/row-panel";
import { SubmitButton } from "@/components/forms/submit-button";
import { MfaRequired } from "@/components/mfa/mfa-required";
import { Button } from "@/components/ui/button";
import { Alert } from "@/components/ui/feedback";
import { Field, Input } from "@/components/ui/form-controls";
import Link from "@/components/ui/link";
import { formatDate, formatDateTime } from "@/core/time";
import { createClient } from "@/lib/supabase/server";
import { getHrWorkspace } from "@/modules/hr/access";
import { PrintButton } from "@/modules/hr/components/print-button";
import {
  deleteDraft,
  saveLetterTemplate,
  sendLetter,
  takeBackLetter,
} from "@/modules/hr/letters/actions";
import { LetterForm } from "@/modules/hr/letters/components/letter-form";
import { LetterNotes } from "@/modules/hr/letters/components/letter-notes";
import { LetterPaper } from "@/modules/hr/letters/components/letter-paper";
import { WRITTEN_STATEMENT_URL, stillEmpty } from "@/modules/hr/letters/content";
import type { HrLetter } from "@/modules/hr/letters/types";
import { twoStepOk } from "@/core/two-step";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("hr.letters");
  return { title: t("one") };
}

/** One letter for HR: a draft to read, change and send; after that what the person has done with it. */
export default async function LetterPage({
  params,
  searchParams,
}: PageProps<"/app/[orgSlug]/staff/documents/letters/[letterId]">) {
  const { orgSlug, letterId } = await params;
  const edit = (await searchParams).edit === "1";
  const ws = await getHrWorkspace(orgSlug);
  if (!z.uuid().safeParse(letterId).success) notFound();
  const t = await getTranslations("hr.letters");
  const slug = ws.organisation.slug;
  const base = `/app/${slug}/staff/documents/letters`;
  const back = { href: base, label: t("title") };
  if (!twoStepOk(ws))
    return (
      <div className="flex flex-col gap-6">
        <PageHeader title={t("one")} back={back} />
        <MfaRequired next={`${base}/${letterId}`} />
      </div>
    );
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("hr_letter", { p_id: letterId });
  if (error?.code === "42501") notFound();
  if (error || !data)
    return (
      <div className="flex flex-col gap-6">
        <PageHeader title={t("one")} back={back} />
        <Alert tone="danger">{t("failed")}</Alert>
      </div>
    );
  const letter = data as unknown as HrLetter;
  const draft = letter.state === "draft";
  const title = t("forPerson", { kind: t(`kinds.${letter.kind}`), name: letter.person });
  const ids = (
    <>
      <input type="hidden" name="orgSlug" value={slug} />
      <input type="hidden" name="letterId" value={letter.id} />
    </>
  );

  if (draft && edit && !letter.mine)
    return (
      <div className="flex flex-col gap-6">
        <PageHeader
          title={title}
          back={{ href: `${base}/${letter.id}`, label: t("backToLetter") }}
        />
        <Alert tone="warning" live={false}>
          {t("startingPoint")}
        </Alert>
        <LetterForm
          orgSlug={slug}
          membershipId={letter.membership_id}
          kind={letter.kind}
          content={letter.content}
          letterId={letter.id}
          seen={letter.updated_at}
        />
      </div>
    );

  const empty = stillEmpty(letter.kind, letter.content);
  const gaps = [
    empty.main.length ? t("empty.main", { list: empty.main.join(", ") }) : null,
    empty.dayOne.length ? t("empty.dayOne", { list: empty.dayOne.join(", ") }) : null,
    empty.twoMonths.length ? t("empty.twoMonths", { list: empty.twoMonths.join(", ") }) : null,
  ].filter(Boolean);
  const facts = [
    letter.sent_at ? t("sentOn", { date: formatDate(letter.sent_at) }) : null,
    letter.state === "sent" ? (letter.opened_at ? t("opened") : t("notOpened")) : null,
    letter.signed_at ? t("signedOn", { date: formatDateTime(letter.signed_at) }) : null,
    letter.state === "refused" ? t("states.refused") : null,
    letter.state === "replaced" ? t("states.replaced") : null,
  ].filter(Boolean);

  return (
    <div className="flex flex-col gap-6">
      <div className="print:hidden">
        <PageHeader
          title={title}
          eyebrow={draft ? t("draftHint") : facts.join(" · ")}
          back={back}
          actions={draft ? undefined : <PrintButton label={t("print")} />}
        />
      </div>
      {draft && gaps.length ? (
        <Alert tone="warning" live={false} title={t("empty.title")} className="print:hidden">
          <ul className="flex flex-col gap-1">
            {gaps.map((g) => (
              <li key={g}>{g}</li>
            ))}
          </ul>
          <a
            href={WRITTEN_STATEMENT_URL}
            target="_blank"
            rel="noreferrer"
            className="font-semibold underline underline-offset-4"
          >
            {t("empty.source")}
          </a>
        </Alert>
      ) : null}
      {draft ? <p className="font-semibold">{t("asTheySee", { name: letter.person })}</p> : null}
      <LetterPaper letter={letter} />
      {letter.mine ? (
        <p className="text-muted-foreground">{t("yourOwn")}</p>
      ) : (
        <div className="flex flex-wrap items-start gap-3 print:hidden">
          {draft ? (
            <>
              <ActionForm action={sendLetter}>
                {ids}
                <input type="hidden" name="fingerprint" value={letter.fingerprint} />
                <SubmitButton size="md">{t("send", { name: letter.person })}</SubmitButton>
              </ActionForm>
              <Button asChild variant="secondary">
                <Link href={`${base}/${letter.id}?edit=1`}>{t("change")}</Link>
              </Button>
            </>
          ) : null}
          {["sent", "refused"].includes(letter.state) ? (
            <Button asChild variant="secondary">
              <Link
                href={`${base}/new?person=${letter.membership_id}&kind=${letter.kind}&replaces=${letter.id}`}
              >
                {t("replace")}
              </Link>
            </Button>
          ) : null}
          {letter.state === "sent" ? (
            <RowPanel id="take-back" label={t("takeBack")} name={title}>
              <ActionForm action={takeBackLetter}>
                {ids}
                <p>{t("takeBackHint")}</p>
                <SubmitButton size="md" variant="secondary" className="self-start">
                  {t("takeBackYes")}
                </SubmitButton>
              </ActionForm>
            </RowPanel>
          ) : null}
          <RowPanel id="template" label={t("template")} name={title}>
            <ActionForm action={saveLetterTemplate} className="md:max-w-md">
              {ids}
              <Field id="t-name" label={t("templateName")} hint={t("templateHint")}>
                <Input name="name" required minLength={2} maxLength={80} />
              </Field>
              <SubmitButton size="md" variant="secondary" className="self-start">
                {t("templateSave")}
              </SubmitButton>
            </ActionForm>
          </RowPanel>
          {draft ? (
            <RowPanel id="delete-draft" label={t("deleteDraft")} name={title}>
              <ActionForm action={deleteDraft}>
                {ids}
                <p>{t("deleteDraftHint")}</p>
                <SubmitButton size="md" variant="secondary" className="self-start">
                  {t("deleteDraftYes")}
                </SubmitButton>
              </ActionForm>
            </RowPanel>
          ) : null}
        </div>
      )}
      {draft || letter.mine ? null : (
        <LetterNotes orgSlug={slug} letter={letter} side="hr" open={letter.state !== "replaced"} />
      )}
    </div>
  );
}
