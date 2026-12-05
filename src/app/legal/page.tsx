import type { Metadata } from "next";
import Link from "next/link";
import { getTranslations } from "next-intl/server";
import { ChevronRight } from "lucide-react";
import type { LegalSlug } from "@/legal/documents";

const groups: { key: string; slugs: LegalSlug[] }[] = [
  { key: "company", slugs: ["company-information"] },
  {
    key: "terms",
    slugs: [
      "terms-of-service",
      "pilot-terms",
      "website-terms-of-use",
      "acceptable-use-policy",
      "ai-assistant-notice",
    ],
  },
  {
    key: "privacy",
    slugs: [
      "privacy-notice",
      "cookie-notice",
      "data-processing-agreement",
      "sub-processors",
      "staff-privacy-notice-template",
    ],
  },
  { key: "more", slugs: ["accessibility-statement", "complaints"] },
];

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("legal");
  return { title: t("title"), description: t("intro") };
}

export default async function LegalIndexPage() {
  const t = await getTranslations("legal");
  return (
    <main id="main" className="mx-auto w-full max-w-3xl px-4 pt-8 pb-16 sm:px-8">
      <h1 className="text-3xl font-extrabold tracking-tight">{t("title")}</h1>
      <p className="text-muted-foreground mt-3">{t("intro")}</p>
      <div className="mt-8 flex flex-col gap-8">
        {groups.map((g) => (
          <section key={g.key} aria-labelledby={`group-${g.key}`}>
            <h2 id={`group-${g.key}`} className="text-lg font-bold">
              {t(`groups.${g.key}`)}
            </h2>
            <ul className="border-border bg-surface mt-3 divide-y rounded-lg border">
              {g.slugs.map((slug) => (
                <li key={slug}>
                  <Link
                    href={`/legal/${slug}`}
                    className="hover:bg-muted flex items-center justify-between gap-3 px-4 py-3 font-medium"
                  >
                    {t(`docs.${slug}`)}
                    <ChevronRight className="text-muted-foreground size-4 shrink-0" aria-hidden />
                  </Link>
                </li>
              ))}
            </ul>
          </section>
        ))}
      </div>
    </main>
  );
}
