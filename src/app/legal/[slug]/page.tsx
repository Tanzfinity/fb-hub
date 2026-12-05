import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { getTranslations } from "next-intl/server";
import { ArrowLeft } from "lucide-react";
import { LegalMarkdown } from "@/components/legal/legal-markdown";
import { legalTokens } from "@/legal/company";
import { isLegalSlug, legalSlugs, readLegalDocument } from "@/legal/documents";

export const dynamicParams = false;

export function generateStaticParams() {
  return legalSlugs.map((slug) => ({ slug }));
}

export async function generateMetadata({ params }: PageProps<"/legal/[slug]">): Promise<Metadata> {
  const { slug } = await params;
  if (!isLegalSlug(slug)) return {};
  const t = await getTranslations("legal");
  return { title: t(`docs.${slug}`) };
}

export default async function LegalDocumentPage({ params }: PageProps<"/legal/[slug]">) {
  const { slug } = await params;
  if (!isLegalSlug(slug)) notFound();
  const t = await getTranslations("legal");
  const source = await readLegalDocument(slug);

  return (
    <main id="main" className="mx-auto w-full max-w-3xl px-4 pt-8 pb-16 sm:px-8">
      <Link
        href="/legal"
        className="text-muted-foreground hover:text-foreground mb-6 inline-flex items-center gap-1 text-sm"
      >
        <ArrowLeft className="size-4" aria-hidden />
        {t("back")}
      </Link>
      <article>
        <LegalMarkdown
          source={source}
          tokens={legalTokens}
          missing={<em className="text-muted-foreground">({t("missing")})</em>}
        />
      </article>
    </main>
  );
}
