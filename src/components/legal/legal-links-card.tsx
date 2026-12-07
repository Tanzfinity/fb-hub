import { getTranslations } from "next-intl/server";
import { ExternalLink, Scale } from "lucide-react";
import Link from "@/components/ui/link";
import { legalPaths, type LegalLinkKey } from "@/legal/links";

const appLinks: LegalLinkKey[] = [
  "privacy",
  "acceptableUse",
  "cookies",
  "terms",
  "ai",
  "complaints",
];

/** "Legal and privacy" links inside the app (More and My profile pages). Open in a new tab. */
export async function LegalLinksCard() {
  const t = await getTranslations("legal");
  return (
    <section
      aria-labelledby="legal-links-title"
      className="bg-surface border-border flex flex-col gap-2 rounded-md border p-4"
    >
      <h2 id="legal-links-title" className="flex items-center gap-2 text-[15px] font-bold">
        <Scale className="text-muted-foreground size-4" aria-hidden />
        {t("appCard.title")}
      </h2>
      <ul className="grid grid-cols-1 gap-x-4 gap-y-1 text-sm sm:grid-cols-2">
        {appLinks.map((key) => (
          <li key={key}>
            <Link
              href={legalPaths[key]}
              target="_blank"
              className="text-accent-text inline-flex min-h-9 items-center gap-1.5 font-semibold underline-offset-2 hover:underline"
            >
              {t(`footerLinks.${key}`)}
              <ExternalLink className="size-3.5" aria-hidden />
              <span className="sr-only">{t("appCard.newTab")}</span>
            </Link>
          </li>
        ))}
      </ul>
      <Link
        href={legalPaths.index}
        target="_blank"
        className="text-muted-foreground hover:text-foreground text-xs underline-offset-2 hover:underline"
      >
        {t("footerLinks.all")}
        <span className="sr-only"> {t("appCard.newTab")}</span>
      </Link>
    </section>
  );
}
