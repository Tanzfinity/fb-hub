import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { getTranslations } from "next-intl/server";
import { z } from "zod";
import { PageHeader } from "@/components/app-shell/page-header";
import { ActionForm } from "@/components/forms/action-form";
import { RowPanel } from "@/components/forms/row-panel";
import { SubmitButton } from "@/components/forms/submit-button";
import { Button } from "@/components/ui/button";
import { Alert } from "@/components/ui/feedback";
import { ListRow, ListRows } from "@/components/ui/list-row";
import { BoxBody } from "@/components/ui/open-row";
import { TintBox } from "@/components/ui/tint-box";
import { getWorkspace, requireModule } from "@/core/tenancy";
import { formatDate, formatDateTime } from "@/core/time";
import { createClient } from "@/lib/supabase/server";
import { PrintButton } from "@/modules/hr/components/print-button";
import { refuseLetter } from "@/modules/hr/letters/actions";
import { LetterNotes } from "@/modules/hr/letters/components/letter-notes";
import { LetterPaper } from "@/modules/hr/letters/components/letter-paper";
import { SignForm } from "@/modules/hr/letters/components/sign-form";
import type { MyLetter } from "@/modules/hr/letters/types";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("hr.letters.my");
  return { title: t("one") };
}

/** The person's own letter (drawing 5, right): read it, ask, sign. Nobody else can open this page for them. */
export default async function MyLetterPage({
  params,
}: PageProps<"/app/[orgSlug]/me/letters/[letterId]">) {
  const { orgSlug, letterId } = await params;
  const ws = await getWorkspace(orgSlug);
  requireModule(ws, "hr_pay");
  if (!z.uuid().safeParse(letterId).success) notFound();
  const t = await getTranslations("hr.letters");
  const tc = await getTranslations("common");
  const slug = ws.organisation.slug;
  const back = { href: `/app/${slug}/me/letters`, label: t("my.title") };
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("hr_my_letter", { p_id: letterId });
  if (error?.code === "42501") notFound();
  if (error || !data)
    return (
      <div className="flex flex-col gap-6">
        <PageHeader title={t("my.one")} back={back} />
        <Alert tone="danger">{t("failed")}</Alert>
      </div>
    );
  const letter = data as unknown as MyLetter;
  const waiting = letter.state === "sent";
  return (
    <div className="flex w-full max-w-4xl flex-col gap-6">
      <div className="print:hidden">
        <PageHeader
          title={waiting ? t(`my.sign.${letter.kind}`) : t("my.one")}
          description={waiting ? t("my.readFirst") : undefined}
          back={back}
          actions={waiting ? undefined : <PrintButton label={t("print")} />}
        />
      </div>
      {letter.state === "signed" ? (
        <Alert tone="success" live={false} className="print:hidden">
          {t("my.signed", { time: formatDateTime(letter.signed_at) })}
        </Alert>
      ) : letter.state === "refused" ? (
        <Alert tone="info" live={false} className="print:hidden">
          {t("my.refused", { date: formatDate(letter.closed_at) })}
        </Alert>
      ) : letter.state === "replaced" ? (
        <Alert tone="info" live={false} className="print:hidden">
          {t("my.replaced")}
        </Alert>
      ) : null}
      <LetterPaper letter={letter} />
      {letter.kind === "contract" ? (
        <div className="print:hidden">
          <ListRows title={t("my.with")} tone="cream">
            <ListRow
              href={`/app/${slug}/me/union-statement`}
              linkProps={{ prefetch: false }}
              title={t("my.union")}
              meta={t("my.unionLine")}
              word={tc("openRow")}
              fullTitle
            />
          </ListRows>
        </div>
      ) : null}
      {waiting ? (
        <TintBox heading="h2" tone="peach" title={t("my.box")} className="print:hidden">
          <BoxBody>
            <SignForm
              orgSlug={slug}
              letterId={letter.id}
              fingerprint={letter.fingerprint}
              kind={letter.kind}
              email={ws.user.email ?? null}
              passwordFirst={letter.password_first}
            />
            <div className="flex flex-wrap items-start gap-2">
              <Button asChild variant="secondary">
                <a href="#question">{t("my.question")}</a>
              </Button>
              <RowPanel id="refuse" label={t("my.refuse")} name={t("my.one")}>
                <ActionForm action={refuseLetter}>
                  <input type="hidden" name="orgSlug" value={slug} />
                  <input type="hidden" name="letterId" value={letter.id} />
                  <p>{t("my.refuseHint")}</p>
                  <SubmitButton size="md" variant="secondary" className="self-start">
                    {t("my.refuseYes")}
                  </SubmitButton>
                </ActionForm>
              </RowPanel>
            </div>
          </BoxBody>
        </TintBox>
      ) : null}
      <LetterNotes
        orgSlug={slug}
        letter={letter}
        side="person"
        open={letter.state !== "replaced"}
      />
    </div>
  );
}
