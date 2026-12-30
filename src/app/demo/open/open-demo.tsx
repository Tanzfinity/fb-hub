"use client";

import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { Loader2 } from "lucide-react";
import { useKeptForm } from "@/components/forms/use-kept-form";
import { SubmitButton } from "@/components/forms/submit-button";
import { Button } from "@/components/ui/button";
import { Alert } from "@/components/ui/feedback";
import { Field, Input } from "@/components/ui/form-controls";
import { createClient, rememberSignIn } from "@/lib/supabase/client";
import { makeAccount, openOwn, openSample, type AccountState } from "./actions";

/** Signs in from the browser, as the sign-in page does. The link opens it again on any day, so it is kept for a while. */
async function signIn(email: string, password: string): Promise<boolean> {
  const auth = createClient().auth;
  await auth.signOut({ scope: "local" });
  rememberSignIn(true);
  const { error } = await auth.signInWithPassword({ email, password });
  if (error) rememberSignIn(false);
  return !error;
}

/** A full page load, so nothing fetched while signed out is used again. */
const go = (path: string) => window.location.assign(path);

async function goToSample(): Promise<string | null> {
  const login = await openSample();
  return login && (await signIn(login.email, login.password)) ? `/app/${login.slug}` : null;
}

/** Opens the demo by itself, or after a press when that would sign somebody else out. */
export function OpenDemo({ kind, ask }: { kind: "own" | "sample"; ask: boolean }) {
  const t = useTranslations("demo.link");
  const [state, setState] = useState<"ask" | "working" | "failed">(ask ? "ask" : "working");
  const running = useRef(false);

  const run = async () => {
    if (running.current) return;
    running.current = true;
    const to = await (kind === "own" ? openOwn() : goToSample()).catch(() => null);
    running.current = false;
    if (to) go(to);
    else setState("failed");
  };

  useEffect(() => {
    if (ask) return;
    const id = window.setTimeout(() => void run(), 0);
    return () => window.clearTimeout(id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ask]);

  if (state === "working")
    return (
      <p role="status" className="flex items-center gap-2 text-sm font-medium">
        <Loader2 className="size-5 animate-spin" aria-hidden />
        {t("opening")}
      </p>
    );
  return (
    <div className="flex flex-col gap-4">
      {state === "failed" ? <Alert tone="warning">{t("busy")}</Alert> : null}
      <Button
        size="lg"
        onClick={() => {
          setState("working");
          void run();
        }}
      >
        {t(state === "failed" ? "tryAgain" : "openSample")}
      </Button>
    </div>
  );
}

/** Looks again while the copy is being made. */
export function LookAgain() {
  const router = useRouter();
  useEffect(() => {
    const id = window.setInterval(() => router.refresh(), 15_000);
    return () => window.clearInterval(id);
  }, [router]);
  return null;
}

/** First opening of a business's own demo: a name and a password, then on to the set-up. */
export function AccountForm({ name, email }: { name: string; email: string }) {
  const t = useTranslations("demo.link");
  const ta = useTranslations("auth");
  const tv = useTranslations("validation");
  const { state, formAction, formRef } = useKeptForm<AccountState>(async (previous, fd) => {
    const made = await makeAccount(previous, fd);
    if (made.email && (await signIn(made.email, String(fd.get("password"))))) {
      go("/onboarding");
      await new Promise((done) => setTimeout(done, 10_000)); // busy until the next page is there
    }
    // The account is there but signing in didn't work: the page now asks to sign in.
    if (made.email) window.location.reload();
    return made;
  }, {});
  return (
    <form ref={formRef} action={formAction} className="flex flex-col gap-5" noValidate>
      {state.error ? <Alert tone="danger">{t("busy")}</Alert> : null}
      <p className="text-sm">{t("accountEmail", { email })}</p>
      {/* for password managers */}
      <input type="hidden" name="username" value={email} autoComplete="username" />
      <Field
        id="fullName"
        label={ta("fullName")}
        error={state.fieldErrors?.fullName && tv(state.fieldErrors.fullName)}
      >
        <Input
          name="fullName"
          defaultValue={state.values?.fullName ?? name}
          autoComplete="name"
          required
          maxLength={120}
        />
      </Field>
      <Field
        id="password"
        label={ta("password")}
        hint={ta("passwordHint")}
        error={state.fieldErrors?.password && tv(state.fieldErrors.password)}
      >
        <Input
          name="password"
          type="password"
          autoComplete="new-password"
          minLength={10}
          maxLength={72}
          required
        />
      </Field>
      <SubmitButton>{t("create")}</SubmitButton>
    </form>
  );
}
