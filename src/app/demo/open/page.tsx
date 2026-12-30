import type { Metadata } from "next";
import { cookies } from "next/headers";
import Link from "next/link";
import { getTranslations } from "next-intl/server";
import { Loader2 } from "lucide-react";
import { SubmitButton } from "@/components/forms/submit-button";
import { buttonVariants } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Alert } from "@/components/ui/feedback";
import { contractEndDate } from "@/core/time";
import { loaded } from "@/lib/supabase/loaded";
import { createClient } from "@/lib/supabase/server";
import { DemoFrame } from "../demo-frame";
import { signInForDemo } from "./actions";
import { DEMO_LINK_COOKIE, demoLinkSchema, type DemoLinkInfo } from "./link";
import { LinkReader } from "./link-reader";
import { AccountForm, LookAgain, OpenDemo } from "./open-demo";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("demo.link");
  return {
    title: t("title"),
    robots: { index: false, follow: false },
    referrer: "no-referrer",
  };
}

async function readLink(): Promise<DemoLinkInfo> {
  const token = (await cookies()).get(DEMO_LINK_COOKIE)?.value;
  if (!token) return { state: "none" };
  const supabase = await createClient();
  const { data } = await loaded(supabase.rpc("demo_link", { p_token: token }));
  return demoLinkSchema.parse(data);
}

/** Where the personal link of a demo leads (public.demo_link says what to show). */
export default async function OpenDemoPage() {
  const link = await readLink();
  const t = await getTranslations("demo.link");
  const until = link.ends_at ? t("until", { date: contractEndDate(link.ends_at) }) : null;
  const own = link.kind === "own";
  const business = link.business ?? "";
  const email = link.email ?? "";

  const [title, body, content] = ((): [string, string | null, React.ReactNode] => {
    const request = (
      <Link href="/request-access?for=demo" className={buttonVariants({ size: "lg" })}>
        {t("contact")}
      </Link>
    );
    switch (link.state) {
      case "none":
        return [t("none"), t("noneBody"), request];
      case "ended":
        return [
          t("ended"),
          !own
            ? t("endedSample")
            : link.kept_until
              ? t("endedOwn", { date: contractEndDate(link.kept_until) })
              : t("endedUnused"),
          request,
        ];
      case "failed":
        return [t("failed"), t("failedBody"), null];
      case "preparing":
        return [
          t("preparing"),
          t("preparingBody"),
          <p key="wait" role="status" className="flex items-center gap-2 text-sm">
            <Loader2 className="size-5 animate-spin" aria-hidden />
            {until}
            <LookAgain />
          </p>,
        ];
      case "account":
        return [
          t("accountTitle", { business }),
          t("accountBody"),
          <AccountForm key="account" name={link.name ?? ""} email={email} />,
        ];
      case "sign_in":
        return [
          t("signInTitle"),
          t("signInBody", { email, business }),
          <form key="sign-in" action={signInForDemo} className="flex flex-col gap-4">
            {link.signed_in ? <Alert live={false}>{t("otherAccount")}</Alert> : null}
            <SubmitButton>{t("signIn")}</SubmitButton>
          </form>,
        ];
      case "open":
        return [
          own ? business : t("sampleTitle"),
          own ? null : t("sampleBody"),
          <div key="open" className="flex flex-col gap-4">
            {until ? <p className="text-sm">{until}</p> : null}
            {link.signed_in ? <Alert live={false}>{t("otherAccount")}</Alert> : null}
            <OpenDemo kind={own ? "own" : "sample"} ask={link.signed_in ?? false} />
          </div>,
        ];
    }
  })();

  return (
    <DemoFrame>
      <LinkReader>
        <Card>
          <CardHeader>
            <CardTitle as="h1" className="text-2xl font-extrabold break-words">
              {title}
            </CardTitle>
            {body ? <CardDescription className="break-words">{body}</CardDescription> : null}
          </CardHeader>
          {content ? <CardContent className="flex flex-col gap-4">{content}</CardContent> : null}
        </Card>
      </LinkReader>
    </DemoFrame>
  );
}
