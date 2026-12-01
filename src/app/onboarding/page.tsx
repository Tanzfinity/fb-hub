import type { Metadata } from "next";
import Link from "next/link";
import { getTranslations } from "next-intl/server";
import { Logo } from "@/components/brand/logo";
import { requireUser } from "@/core/auth";
import { OnboardingForm } from "./onboarding-form";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("onboarding");
  return { title: t("title") };
}

export default async function OnboardingPage() {
  await requireUser("/onboarding");
  return (
    <div className="flex min-h-full flex-1 flex-col items-center px-4 py-10 sm:py-16">
      <Link href="/" className="mb-8" aria-label="F&B Hub home">
        <Logo />
      </Link>
      <main id="main" className="w-full max-w-xl">
        <OnboardingForm />
      </main>
    </div>
  );
}
