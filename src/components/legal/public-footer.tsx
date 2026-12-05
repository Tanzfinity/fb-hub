import { getTranslations } from "next-intl/server";
import Link from "@/components/ui/link";
import { CompanyDetails } from "@/components/legal/company-details";
import { legalPaths, shortLegalLinks } from "@/legal/links";
import { cn } from "@/lib/utils";

/**
 * Footer for public pages (sign-in, request access, demo, Help Centre, invitations):
 * the company details the law asks for on every page of the website, and the main
 * legal links. The landing page has its own, fuller footer.
 */
export async function PublicFooter({ className }: { className?: string }) {
  const t = await getTranslations("legal");
  return (
    <footer className={cn("text-muted-foreground flex flex-col gap-2 text-xs", className)}>
      <nav aria-label={t("footerNav")}>
        <ul className="flex flex-wrap gap-x-4">
          {shortLegalLinks.map((key) => (
            <li key={key}>
              <Link
                href={legalPaths[key]}
                className="hover:text-foreground inline-flex min-h-6 items-center underline-offset-2 hover:underline"
              >
                {t(`footerLinks.${key}`)}
              </Link>
            </li>
          ))}
          <li>
            <Link
              href={legalPaths.index}
              className="hover:text-foreground inline-flex min-h-6 items-center underline-offset-2 hover:underline"
            >
              {t("footerLinks.all")}
            </Link>
          </li>
        </ul>
      </nav>
      <CompanyDetails className="flex flex-col gap-1" />
    </footer>
  );
}
