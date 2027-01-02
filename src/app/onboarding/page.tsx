import type { Metadata } from "next";
import Link from "next/link";
import { getTranslations } from "next-intl/server";
import { PagePerson } from "@/components/forms/page-person";
import { Logo } from "@/components/brand/logo";
import { Clock } from "lucide-react";
import { buttonVariants } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { EmptyState } from "@/components/ui/feedback";
import { signOut } from "@/app/(auth)/actions";
import { requireUser } from "@/core/auth";
import { createClient } from "@/lib/supabase/server";
import { loaded } from "@/lib/supabase/loaded";
import { OnboardingForm } from "./onboarding-form";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("onboarding");
  return { title: t("title") };
}

export default async function OnboardingPage() {
  const user = await requireUser("/onboarding");
  const supabase = await createClient();
  const [{ data: allowed }, { data: demo }] = await Promise.all([
    loaded(supabase.rpc("can_create_organisation")),
    loaded(supabase.rpc("my_demo_to_set_up")),
  ]);
  const business = (demo as { business: string } | null)?.business;
  const t = await getTranslations("access.pending");
  return (
    <div
      data-look="sunrise-colours"
      className="flex min-h-full flex-1 flex-col items-center px-4 py-10 sm:py-16"
    >
      <PagePerson id={user.id} />
      <Link href="/" className="mb-8" aria-label="Taventra Hub home">
        <Logo />
      </Link>
      <main id="main" className="w-full max-w-xl">
        {allowed ? (
          <OnboardingForm business={business} />
        ) : (
          // New workspaces need approval; invited staff join through their invitation link.
          <Card>
            <EmptyState
              icon={Clock}
              title={t("title")}
              body={t("body")}
              action={
                <div className="flex flex-wrap justify-center gap-3">
                  <Link href="/request-access" className={buttonVariants()}>
                    {t("request")}
                  </Link>
                  <form action={signOut}>
                    <button type="submit" className={buttonVariants({ variant: "ghost" })}>
                      {t("signOut")}
                    </button>
                  </form>
                </div>
              }
            />
          </Card>
        )}
      </main>
    </div>
  );
}
