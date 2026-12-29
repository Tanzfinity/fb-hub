import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import { PageHeader } from "@/components/app-shell/page-header";
import { ActionForm } from "@/components/forms/action-form";
import { ClientIdField } from "@/components/forms/client-id-field";
import { SubmitButton } from "@/components/forms/submit-button";
import { Alert, EmptyState } from "@/components/ui/feedback";
import { Field, Textarea } from "@/components/ui/form-controls";
import Link from "@/components/ui/link";
import { BoxBody, OpenRow, OpenRows } from "@/components/ui/open-row";
import { TintBox } from "@/components/ui/tint-box";
import { getWorkspace, requireModule } from "@/core/tenancy";
import { formatDate } from "@/core/time";
import { loaded } from "@/lib/supabase/loaded";
import { createClient } from "@/lib/supabase/server";
import { askHr, deleteQuestion, sayInQuestion } from "@/modules/hr/listening/actions";
import { Notes } from "@/modules/hr/listening/components/notes";
import { ToSpeakUp } from "@/modules/hr/listening/components/to-speak-up";
import type { MyQuestions } from "@/modules/hr/listening/shared";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("hr.listening.ask");
  return { title: t("title") };
}

/** Everyday questions to HR. Not Speak up: the page says so, and only the person can take one there. */
export default async function AskHrPage({ params }: PageProps<"/app/[orgSlug]/me/ask-hr">) {
  const { orgSlug } = await params;
  const ws = await getWorkspace(orgSlug);
  requireModule(ws, "hr_pay");
  const t = await getTranslations("hr.listening.ask");
  const slug = ws.organisation.slug;
  const supabase = await createClient();
  const { data } = await loaded(supabase.rpc("hr_my_questions", { p_org: ws.organisation.id }));
  const page = data as unknown as MyQuestions;
  return (
    <div className="flex w-full max-w-2xl flex-col gap-5">
      <PageHeader
        back={{ href: `/app/${slug}/me`, label: t("back") }}
        title={t("title")}
        description={t("description")}
      />
      <Alert tone="info" live={false}>
        {page.speak_up
          ? t.rich("notSpeakUp", {
              a: (c) => (
                <Link
                  href={`/app/${slug}/me/speak-up`}
                  prefetch={false}
                  className="font-semibold underline underline-offset-4"
                >
                  {c}
                </Link>
              ),
            })
          : t("notForComplaints")}
      </Alert>
      {page.on && page.readers.length ? (
        <TintBox heading="h2" tone="peach" title={t("new")}>
          <BoxBody>
            <ActionForm action={askHr} autoComplete="off">
              <input type="hidden" name="orgSlug" value={slug} />
              <ClientIdField />
              <Field
                id="ask-words"
                label={t("question")}
                hint={t("readBy", { names: page.readers.join(", ") })}
              >
                <Textarea name="words" rows={4} required minLength={2} maxLength={2000} />
              </Field>
              <SubmitButton className="self-start max-md:w-full">{t("send")}</SubmitButton>
            </ActionForm>
          </BoxBody>
        </TintBox>
      ) : (
        <EmptyState
          title={t(page.on ? "nobody" : "off")}
          body={t(page.on ? "nobodyHint" : "offHint")}
        />
      )}
      {page.questions.length ? (
        <TintBox heading="h2" tone="cream" title={t("mine")} count={page.questions.length}>
          <OpenRows>
            {page.questions.map((q) => (
              <OpenRow
                key={q.id}
                title={<span className="line-clamp-2">{q.notes[0]?.words}</span>}
                meta={
                  q.answered
                    ? t("answered", { date: formatDate(q.last_at) })
                    : t("waiting", { date: formatDate(q.last_at) })
                }
              >
                <div className="flex flex-col gap-5">
                  <Notes notes={q.notes} side="person" />
                  <ActionForm action={sayInQuestion} autoComplete="off">
                    <input type="hidden" name="orgSlug" value={slug} />
                    <input type="hidden" name="questionId" value={q.id} />
                    <Field id={`ask-more-${q.id}`} label={t("more")}>
                      <Textarea name="words" rows={3} required minLength={2} maxLength={2000} />
                    </Field>
                    <SubmitButton size="md" variant="secondary" className="self-start">
                      {t("send")}
                    </SubmitButton>
                  </ActionForm>
                  <div className="flex flex-wrap gap-3">
                    {page.speak_up ? (
                      <ToSpeakUp
                        orgSlug={slug}
                        words={q.notes
                          .filter((n) => n.from_person)
                          .map((n) => n.words)
                          .join("\n\n")}
                      />
                    ) : null}
                    <ActionForm action={deleteQuestion}>
                      <input type="hidden" name="orgSlug" value={slug} />
                      <input type="hidden" name="questionId" value={q.id} />
                      <SubmitButton size="md" variant="secondary">
                        {t("delete")}
                      </SubmitButton>
                    </ActionForm>
                  </div>
                  <p className="text-muted-foreground text-sm">{t("deleteHint")}</p>
                </div>
              </OpenRow>
            ))}
          </OpenRows>
        </TintBox>
      ) : null}
    </div>
  );
}
