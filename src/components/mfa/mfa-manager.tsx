"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { Alert, Badge } from "@/components/ui/feedback";
import { Button } from "@/components/ui/button";
import { Field, Input } from "@/components/ui/form-controls";
import { checkPassword } from "@/lib/supabase/check-password";
import { createClient } from "@/lib/supabase/client";
import { verifyTotp } from "./verify-totp";

export type FactorSummary = { id: string; name: string; createdAt: string };

/**
 * Set up or remove an authenticator app (TOTP) for two-step sign-in.
 * Talks to Supabase Auth from the browser so the upgraded session is stored.
 */
export function MfaManager({
  factors,
  verifiedThisSession,
  next,
  email,
}: {
  factors: FactorSummary[];
  verifiedThisSession: boolean;
  next: string | null;
  /** Whose password to ask for before adding an app; null for a demo visitor, who has none. */
  email: string | null;
}) {
  const t = useTranslations("mfa.manage");
  const router = useRouter();
  const [enrol, setEnrol] = useState<{ id: string; qr: string; secret: string } | null>(null);
  const [code, setCode] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function start(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setBusy(true);
    // Someone at a device left signed in must not be able to add an app of their own.
    const problem = email ? await checkPassword(email, password) : null;
    if (problem) {
      setBusy(false);
      if (problem.code === "invalid_credentials") return setError(t("wrongPassword"));
      return setError(
        t(problem.code === "over_request_rate_limit" ? "tooManyAttempts" : "startError"),
      );
    }
    setPassword("");
    const supabase = createClient();
    // Remove any half-finished set-up first (unverified apps never protected anything).
    const { data: list } = await supabase.auth.mfa.listFactors();
    for (const f of list?.all ?? []) {
      if (f.status !== "verified") await supabase.auth.mfa.unenroll({ factorId: f.id });
    }
    const { data, error: failed } = await supabase.auth.mfa.enroll({
      factorType: "totp",
      friendlyName: `${t("appName")} ${new Date().toISOString().slice(0, 16)}`,
    });
    setBusy(false);
    if (failed || !data) return setError(t("startError"));
    setEnrol({ id: data.id, qr: data.totp.qr_code, secret: data.totp.secret });
  }

  async function confirm(e: React.FormEvent) {
    e.preventDefault();
    if (!enrol) return;
    setError(null);
    setBusy(true);
    const supabase = createClient();
    const err = await verifyTotp(supabase, enrol.id, code.replace(/\s/g, ""));
    setBusy(false);
    if (err) return setError(t("wrongCode"));
    setEnrol(null);
    setCode("");
    if (next) router.push(next);
    router.refresh();
  }

  async function remove(id: string) {
    if (!window.confirm(t("removeConfirm"))) return;
    setError(null);
    setBusy(true);
    const supabase = createClient();
    const { error: err } = await supabase.auth.mfa.unenroll({ factorId: id });
    if (!err) await supabase.auth.refreshSession();
    setBusy(false);
    if (err) return setError(t("removeError"));
    router.refresh();
  }

  return (
    <div className="flex flex-col gap-4">
      {error ? <Alert tone="danger">{error}</Alert> : null}

      {factors.length ? (
        <ul className="divide-border border-border divide-y rounded-md border">
          {factors.map((f) => (
            <li key={f.id} className="flex flex-wrap items-center gap-3 p-3">
              <span className="flex-1 font-medium">{t("appName")}</span>
              <Badge tone="success">{t("on")}</Badge>
              {verifiedThisSession ? (
                <Button
                  type="button"
                  variant="secondary"
                  size="sm"
                  className="h-11 sm:h-9"
                  disabled={busy}
                  onClick={() => remove(f.id)}
                >
                  {t("remove")}
                </Button>
              ) : null}
            </li>
          ))}
        </ul>
      ) : null}

      {enrol ? (
        <form onSubmit={confirm} className="flex flex-col gap-4">
          <ol className="flex list-decimal flex-col gap-2 pl-5 text-sm">
            <li>{t("step1")}</li>
            <li>{t("step2")}</li>
            <li>{t("step3")}</li>
          </ol>
          {/* eslint-disable-next-line @next/next/no-img-element -- a data: URL from Supabase Auth */}
          <img
            src={enrol.qr}
            alt={t("qrAlt")}
            width={192}
            height={192}
            className="paper rounded-md border p-2"
          />
          <p className="text-sm">
            {t("secretLabel")}{" "}
            <code
              className="bg-surface-muted rounded px-1 font-mono break-all"
              data-testid="totp-secret"
            >
              {enrol.secret}
            </code>
          </p>
          <Field id="mfa-code" label={t("codeLabel")} hint={t("codeHint")}>
            <Input
              name="code"
              inputMode="numeric"
              autoComplete="one-time-code"
              pattern="[0-9 ]{6,7}"
              maxLength={7}
              required
              value={code}
              onChange={(e) => setCode(e.target.value)}
            />
          </Field>
          <div className="flex gap-2">
            <Button type="submit" disabled={busy}>
              {t("confirm")}
            </Button>
            <Button type="button" variant="ghost" onClick={() => setEnrol(null)}>
              {t("cancel")}
            </Button>
          </div>
        </form>
      ) : factors.length ? null : (
        <form onSubmit={start} className="flex flex-col gap-4">
          {email ? (
            <Field id="mfa-password" label={t("passwordLabel")} hint={t("passwordHint")}>
              <Input
                name="password"
                type="password"
                autoComplete="current-password"
                required
                value={password}
                onChange={(e) => setPassword(e.target.value)}
              />
            </Field>
          ) : null}
          <Button type="submit" disabled={busy} className="self-start">
            {t("start")}
          </Button>
        </form>
      )}
    </div>
  );
}
