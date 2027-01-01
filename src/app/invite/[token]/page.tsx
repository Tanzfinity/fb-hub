import type { Metadata } from "next";
import Link from "next/link";
import { getTranslations } from "next-intl/server";
import { MailWarning, UserPlus } from "lucide-react";
import { Logo } from "@/components/brand/logo";
import { PublicFooter } from "@/components/legal/public-footer";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Alert, EmptyState } from "@/components/ui/feedback";
import { ActionForm } from "@/components/forms/action-form";
import { SubmitButton } from "@/components/forms/submit-button";
import { createClient } from "@/lib/supabase/server";
import { assertLoaded, loaded } from "@/lib/supabase/loaded";
import { signOut } from "@/app/(auth)/actions";
import { acceptInvitation } from "./actions";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("invite");
  return { title: t("title"), robots: { index: false, follow: false } };
}

export default async function InvitePage({ params }: PageProps<"/invite/[token]">) {
  const { token } = await params;
  const t = await getTranslations("invite");
  const supabase = await createClient();

  const valid = /^[A-Za-z0-9_-]{32,128}$/.test(token);
  const [{ data: rows }, auth] = await Promise.all([
    loaded(
      valid ? supabase.rpc("get_invitation", { p_token: token }) : Promise.resolve({ data: [] }),
    ),
    supabase.auth.getUser(),
  ]);
  // Supabase answers "not signed in" as an error, and most people who open an invitation are not
  // signed in. Only when the sign-in service could not answer is this page unsure.
  if (auth.error?.name === "AuthRetryableFetchError" || (auth.error?.status ?? 0) >= 500)
    assertLoaded(auth);
  const invitation = rows?.[0];
  const user = auth.data.user;
  const next = `/invite/${token}`;

  let body: React.ReactNode;
  if (!invitation) {
    body = (
      <>
        <h1 className="sr-only">{t("title")}</h1>
        <EmptyState icon={MailWarning} title={t("invalid")} body={t("invalidBody")} />
      </>
    );
  } else if (invitation.status !== "valid") {
    body = (
      <>
        <h1 className="sr-only">{t("title")}</h1>
        <EmptyState
          icon={MailWarning}
          title={t(`status.${invitation.status}`)}
          body={t("askForNew")}
        />
      </>
    );
  } else {
    const emailMatches = user?.email?.toLowerCase() === invitation.email.toLowerCase();
    body = (
      <>
        <CardHeader>
          <span className="bg-primary/10 mb-2 flex size-12 items-center justify-center rounded-full">
            <UserPlus className="text-primary size-6" aria-hidden />
          </span>
          <CardTitle
            as="h1"
            className="text-[26px] leading-tight font-semibold tracking-[-0.025em] sm:text-[30px]"
          >
            {t("heading", { organisation: invitation.organisation_name })}
          </CardTitle>
          <CardDescription>
            {t("details", { role: invitation.role_name, email: invitation.email })}
          </CardDescription>
        </CardHeader>
        <CardContent className="flex flex-col gap-4">
          {!user ? (
            <>
              <p className="text-muted-foreground text-sm">{t("signInFirst")}</p>
              <Button asChild size="lg">
                {/* The form looks the email up from the invitation: it is never in the address. */}
                <Link href={`/sign-up?next=${encodeURIComponent(next)}`}>{t("createAccount")}</Link>
              </Button>
              <Button asChild size="lg" variant="secondary">
                <Link href={`/sign-in?next=${encodeURIComponent(next)}`}>{t("signIn")}</Link>
              </Button>
            </>
          ) : emailMatches ? (
            <ActionForm action={acceptInvitation}>
              <input type="hidden" name="token" value={token} />
              <SubmitButton>{t("accept")}</SubmitButton>
            </ActionForm>
          ) : (
            <>
              <Alert tone="warning">
                {t("wrongAccount", { current: user.email ?? "", invited: invitation.email })}
              </Alert>
              <form action={signOut}>
                <SubmitButton variant="secondary" className="w-full">
                  {t("switchAccount")}
                </SubmitButton>
              </form>
            </>
          )}
        </CardContent>
      </>
    );
  }

  return (
    <div
      data-look="sunrise-colours"
      className="flex min-h-full flex-1 flex-col items-center justify-center px-4 py-10 sm:py-16"
    >
      <Link href="/" className="mb-8" aria-label="Taventra Hub home">
        <Logo />
      </Link>
      <main id="main" className="w-full max-w-md">
        <Card>{body}</Card>
      </main>
      <PublicFooter className="mt-10 w-full max-w-md" />
    </div>
  );
}
