import type { Metadata } from "next";
import Link from "next/link";
import { getTranslations } from "next-intl/server";
import { Info } from "lucide-react";
import { INTEGRATION_CATEGORIES, INTEGRATIONS } from "./integrations";
import { IntegrationLogo, IntegrationStatusBadge } from "./integration-ui";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("integrations");
  return { title: t("title"), description: t("description") };
}

export default async function IntegrationsPage() {
  const t = await getTranslations("integrations");
  return (
    <main id="main" className="mx-auto w-full max-w-6xl px-4 pt-8 pb-16 sm:px-8">
      <h1 className="text-3xl font-extrabold tracking-tight">{t("title")}</h1>
      <p className="text-muted-foreground mt-3 max-w-2xl">{t("intro")}</p>
      <div className="border-border bg-surface mt-6 flex max-w-3xl gap-3 rounded-lg border p-4 text-sm">
        <Info className="text-info mt-0.5 size-4 shrink-0" aria-hidden />
        <div className="flex flex-col gap-1">
          <p>{t("topNote")}</p>
          <p className="text-muted-foreground">{t("ownersNote")}</p>
        </div>
      </div>

      <div className="mt-10 flex flex-col gap-12">
        {INTEGRATION_CATEGORIES.map((category) => {
          const list = INTEGRATIONS.filter((i) => i.category === category);
          return (
            <section key={category} aria-labelledby={`cat-${category}`}>
              <h2 id={`cat-${category}`} className="text-lg font-bold">
                {t(`categories.${category}`)}
              </h2>
              <ul className="mt-4 grid grid-cols-1 gap-4 min-[420px]:grid-cols-2 md:grid-cols-3 lg:grid-cols-4">
                {list.map((i) => (
                  <li key={i.key} className="flex">
                    <Link
                      href={`/integrations/${i.key}`}
                      className="border-border bg-surface hover:bg-surface-muted flex w-full flex-col gap-3 rounded-lg border p-4 transition-colors"
                    >
                      <IntegrationLogo
                        integration={i}
                        alt={t("logoAlt", { name: i.name })}
                        className="h-24 w-full"
                      />
                      <span className="font-semibold">{i.name}</span>
                      <span className="mt-auto">
                        <IntegrationStatusBadge status={i.status} label={t(`status.${i.status}`)} />
                      </span>
                    </Link>
                  </li>
                ))}
              </ul>
            </section>
          );
        })}
      </div>

      <p className="text-muted-foreground border-border mt-12 border-t pt-6 text-sm">
        {t("ownersNote")}
      </p>
    </main>
  );
}
