import { getTranslations } from "next-intl/server";
import Link from "@/components/ui/link";
import { TintBox } from "@/components/ui/tint-box";
import { legalPaths, type LegalLinkKey } from "@/legal/links";

const appLinks: LegalLinkKey[] = [
  "privacy",
  "acceptableUse",
  "cookies",
  "terms",
  "ai",
  "complaints",
];

/** "Legal and privacy" links inside the app (More and Me pages). Open in a new tab; 44 px targets. */
export async function LegalLinksCard() {
  const t = await getTranslations("legal");
  return (
    <TintBox heading="h2" title={t("appCard.title")} aria-label={t("appCard.title")} tone="mauve">
      <ul className="border-border grid grid-cols-1 gap-x-4 border-t px-5 pt-2 text-sm sm:grid-cols-2">
        {appLinks.map((key) => (
          <li key={key}>
            <Link
              href={legalPaths[key]}
              target="_blank"
              className="text-accent-text inline-flex min-h-11 items-center gap-1.5 font-semibold underline-offset-2 hover:underline"
            >
              {t(`footerLinks.${key}`)}
              <span className="sr-only">{t("appCard.newTab")}</span>
            </Link>
          </li>
        ))}
      </ul>
      <Link
        href={legalPaths.index}
        target="_blank"
        className="text-muted-foreground hover:text-foreground inline-flex min-h-11 items-center self-start px-5 pb-2 text-xs underline-offset-2 hover:underline"
      >
        {t("footerLinks.all")}
        <span className="sr-only"> {t("appCard.newTab")}</span>
      </Link>
    </TintBox>
  );
}
