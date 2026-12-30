import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { getTranslations } from "next-intl/server";
import { Logo } from "@/components/brand/logo";
import { Alert } from "@/components/ui/feedback";
import { requireUser } from "@/core/auth";
import { myEndedDemo } from "@/core/tenancy";
import { formatDateTime } from "@/core/time";
import { EndedDemoPage } from "./ended-demo";
import { createClient } from "@/lib/supabase/server";
import { loaded } from "@/lib/supabase/loaded";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("suspended");
  return { title: t("title"), robots: { index: false, follow: false } };
}

/** Shown to members of a business that Taventra Hub has suspended. */
export default async function SuspendedPage({ params }: PageProps<"/suspended/[slug]">) {
  const { slug } = await params;
  await requireUser(`/suspended/${slug}`);
  const t = await getTranslations("suspended");
  const ended = await myEndedDemo(slug);
  if (ended) return <EndedDemoPage demo={ended} />;
  const supabase = await createClient();
  const { data } = await loaded(supabase.rpc("my_suspended_workspace", { p_slug: slug }));
  const info = data as { name: string; reason: string | null; since: string } | null;
  if (!info) notFound();
  return (
    <div
      data-look="sunrise-colours"
      className="flex min-h-full flex-1 flex-col items-center px-4 py-12"
    >
      <Link href="/app" className="mb-8" aria-label="Taventra Hub">
        <Logo />
      </Link>
      <main id="main" className="flex w-full max-w-lg flex-col gap-4">
        <h1 className="text-[26px] leading-tight font-semibold tracking-[-0.025em] sm:text-[30px]">
          {t("heading", { name: info.name })}
        </h1>
        <Alert tone="warning" title={t("since", { when: formatDateTime(info.since) })}>
          {info.reason ? t("reason", { reason: info.reason }) : t("noReason")}
        </Alert>
        <p className="text-muted-foreground text-sm">{t("help")}</p>
        <Link href="/app" className="text-primary text-sm font-semibold hover:underline">
          {t("other")}
        </Link>
      </main>
    </div>
  );
}
