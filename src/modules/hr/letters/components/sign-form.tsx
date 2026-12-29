"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { ActionForm } from "@/components/forms/action-form";
import { SubmitButton } from "@/components/forms/submit-button";
import { CheckboxTile } from "@/components/ui/checkbox-tile";
import { Field, Input } from "@/components/ui/form-controls";
import type { ActionResult } from "@/core/action-result";
import { signLetter } from "../actions";
import { signWithPassword } from "../sign";
import type { LetterKind } from "../content";

/**
 * The person signs with their typed name. On a device that wasn't signed in during the last 10
 * minutes the password comes too; it goes from the browser to Supabase, never through our server.
 */
export function SignForm({
  orgSlug,
  letterId,
  fingerprint,
  kind,
  email,
  passwordFirst,
}: {
  orgSlug: string;
  letterId: string;
  fingerprint: string;
  kind: LetterKind;
  email: string | null;
  passwordFirst: boolean;
}) {
  const t = useTranslations("hr.letters");
  const router = useRouter();
  const [ask, setAsk] = useState(passwordFirst);

  const sign = async (state: ActionResult, fd: FormData): Promise<ActionResult> => {
    if (!ask || !email) {
      const result = await signLetter(state, fd);
      // The page was open for longer than the 10 minutes.
      if (result.status === "error") setAsk(true);
      return result;
    }
    const result = await signWithPassword(fd, email, {
      incomplete: t("errors.sign"),
      password: t("errors.password"),
      wrongPassword: t("errors.wrongPassword"),
      failed: t("errors.signFailed"),
      done: t("signedThanks"),
    });
    if (result.status === "success") router.refresh();
    return result;
  };

  return (
    <ActionForm action={sign}>
      <input type="hidden" name="orgSlug" value={orgSlug} />
      <input type="hidden" name="letterId" value={letterId} />
      <input type="hidden" name="fingerprint" value={fingerprint} />
      <Field id="sign-name" label={t("my.name")}>
        <Input name="name" autoComplete="name" required minLength={2} maxLength={120} />
      </Field>
      {ask && email ? (
        <Field id="sign-password" label={t("my.password")} hint={t("my.passwordHint")}>
          <Input name="password" type="password" autoComplete="current-password" required />
        </Field>
      ) : null}
      <CheckboxTile name="agree" value="on" label={t(`my.agree.${kind}`)} />
      <SubmitButton className="max-md:w-full">{t(`my.sign.${kind}`)}</SubmitButton>
    </ActionForm>
  );
}
