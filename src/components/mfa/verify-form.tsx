"use client";

import { useState } from "react";
import { useTranslations } from "next-intl";
import { Alert } from "@/components/ui/feedback";
import { Button } from "@/components/ui/button";
import { Field, Input } from "@/components/ui/form-controls";
import { createClient } from "@/lib/supabase/client";
import { verifyAnyTotp } from "./verify-totp";

/** The second step of sign-in: a 6-digit code from any of the person's authenticator apps. */
export function VerifyForm({ factorIds, next }: { factorIds: string[]; next: string }) {
  const t = useTranslations("mfa.verify");
  const [code, setCode] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setBusy(true);
    const supabase = createClient();
    const err = await verifyAnyTotp(supabase, factorIds, code.replace(/\s/g, ""));
    if (err) {
      setBusy(false);
      return setError(t("wrongCode"));
    }
    // A full page load: nothing read before the code is reused, and the server can set the new
    // session's cookies itself (session-cookie.ts).
    window.location.replace(next);
  }

  return (
    <form onSubmit={submit} className="flex flex-col gap-4">
      {error ? <Alert tone="danger">{error}</Alert> : null}
      <Field id="verify-code" label={t("codeLabel")} hint={t("codeHint")}>
        <Input
          name="code"
          inputMode="numeric"
          autoComplete="one-time-code"
          pattern="[0-9 ]{6,7}"
          maxLength={7}
          required
          autoFocus
          value={code}
          onChange={(e) => setCode(e.target.value)}
        />
      </Field>
      <Button type="submit" disabled={busy}>
        {t("submit")}
      </Button>
    </form>
  );
}
