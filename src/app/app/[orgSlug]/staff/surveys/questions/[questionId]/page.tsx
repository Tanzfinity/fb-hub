import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { getTranslations } from "next-intl/server";
import { PageHeader } from "@/components/app-shell/page-header";
import { ActionForm } from "@/components/forms/action-form";
import { SubmitButton } from "@/components/forms/submit-button";
import { MfaRequired } from "@/components/mfa/mfa-required";
import { Field, Textarea } from "@/components/ui/form-controls";
import { BoxBody } from "@/components/ui/open-row";
import { TintBox } from "@/components/ui/tint-box";
import { uuidSchema } from "@/core/schemas";
import { assertLoaded } from "@/lib/supabase/loaded";
import { createClient } from "@/lib/supabase/server";
import { getHrWorkspace } from "@/modules/hr/access";
import { sayInQuestion } from "@/modules/hr/listening/actions";
import { Notes } from "@/modules/hr/listening/components/notes";
import type { Question } from "@/modules/hr/listening/shared";
import { twoStepOk } from "@/core/two-step";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("hr.listening.inbox");
  return { title: t("one") };
}

/** One question and HR's answer. */
export default async function HrQuestionPage({
  params,
}: PageProps<"/app/[orgSlug]/staff/surveys/questions/[questionId]">) {
  const { orgSlug, questionId } = await params;
  const ws = await getHrWorkspace(orgSlug);
  if (!uuidSchema.safeParse(questionId).success) notFound();
  const t = await getTranslations("hr.listening.inbox");
  const slug = ws.organisation.slug;
  const back = { href: `/app/${slug}/staff/surveys/questions`, label: t("back") };
  if (!twoStepOk(ws))
    return (
      <div className="flex flex-col gap-6">
        <PageHeader title={t("one")} back={back} />
        <MfaRequired next={`/app/${slug}/staff/surveys/questions/${questionId}`} />
      </div>
    );
  const supabase = await createClient();
  const result = await supabase.rpc("hr_question", { p_id: questionId });
  if (result.error?.code === "P0002") notFound();
  assertLoaded(result);
  const q = result.data as unknown as Question & { name: string };
  return (
    <div className="flex max-w-3xl flex-col gap-6">
      <PageHeader title={t("one")} description={q.name} back={back} />
      <TintBox heading="h2" tone="peach" title={t("thread")}>
        <BoxBody>
          <Notes notes={q.notes} side="hr" />
          <ActionForm action={sayInQuestion} autoComplete="off">
            <input type="hidden" name="orgSlug" value={slug} />
            <input type="hidden" name="questionId" value={q.id} />
            <Field id="answer-words" label={t("answer")}>
              <Textarea name="words" rows={5} required minLength={2} maxLength={2000} />
            </Field>
            <SubmitButton className="self-start max-md:w-full">{t("send")}</SubmitButton>
          </ActionForm>
        </BoxBody>
        <BoxBody className="text-muted-foreground text-sm">{t("complaint")}</BoxBody>
      </TintBox>
    </div>
  );
}
