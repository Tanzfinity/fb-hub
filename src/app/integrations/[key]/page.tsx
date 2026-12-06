import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { getTranslations } from "next-intl/server";
import { ArrowLeft } from "lucide-react";
import { getIntegration, INTEGRATIONS, logoAltName } from "../integrations";
import { IntegrationLogo, IntegrationStatusBadge } from "../integration-ui";

export const dynamicParams = false;

export function generateStaticParams() {
  return INTEGRATIONS.map((i) => ({ key: i.key }));
}

export async function generateMetadata({
  params,
}: PageProps<"/integrations/[key]">): Promise<Metadata> {
  const { key } = await params;
  const integration = getIntegration(key);
  if (!integration) return {};
  const t = await getTranslations("integrations");
  return { title: integration.name, description: t(`items.${key}.summary`) };
}

export default async function IntegrationPage({ params }: PageProps<"/integrations/[key]">) {
  const { key } = await params;
  const integration = getIntegration(key);
  if (!integration) notFound();
  const t = await getTranslations("integrations");
  const brings = t.raw(`items.${key}.brings`) as string[];

  return (
    <main id="main" className="mx-auto w-full max-w-3xl px-4 pt-8 pb-16 sm:px-8">
      <Link
        href="/integrations"
        className="text-muted-foreground hover:text-foreground mb-6 inline-flex items-center gap-1 text-sm"
      >
        <ArrowLeft className="size-4" aria-hidden />
        {t("back")}
      </Link>
      <div className="flex flex-col gap-5 sm:flex-row sm:items-center">
        <IntegrationLogo
          integration={integration}
          alt={t("logoAlt", { name: logoAltName(integration) })}
          className="h-28 w-full shrink-0 sm:w-56"
        />
        <div className="flex flex-col items-start gap-2">
          <h1 className="text-3xl font-extrabold tracking-tight">{integration.name}</h1>
          <IntegrationStatusBadge
            status={integration.status}
            label={t(`status.${integration.status}`)}
          />
          <p className="text-muted-foreground text-sm">{t(`categories.${integration.category}`)}</p>
        </div>
      </div>

      <div className="border-border bg-surface mt-8 flex flex-col divide-y rounded-lg border">
        <section aria-labelledby="summary" className="p-5">
          <h2 id="summary" className="font-semibold">
            {t("detail.summary")}
          </h2>
          <p className="mt-2">{t(`items.${key}.summary`)}</p>
        </section>
        <section aria-labelledby="brings" className="p-5">
          <h2 id="brings" className="font-semibold">
            {t(`detail.brings.${integration.category}`)}
          </h2>
          <ul className="mt-2 list-disc space-y-1 pl-5">
            {brings.map((b) => (
              <li key={b}>{b}</li>
            ))}
          </ul>
        </section>
        <section aria-labelledby="where" className="p-5">
          <h2 id="where" className="font-semibold">
            {t("detail.where")}
          </h2>
          <p className="mt-2">{t(`items.${key}.where`)}</p>
        </section>
        <section aria-labelledby="needs" className="p-5">
          <h2 id="needs" className="font-semibold">
            {t("detail.needs")}
          </h2>
          <p className="mt-2">{t(`items.${key}.needs`)}</p>
        </section>
      </div>

      <p className="text-muted-foreground mt-6 text-sm">
        {t("topNote")}
        {integration.category === "pms" ? ` ${t("pmsNote")}` : null}
      </p>
      <p className="text-muted-foreground border-border mt-10 border-t pt-6 text-sm">
        {t("ownersNote")}
      </p>
    </main>
  );
}
