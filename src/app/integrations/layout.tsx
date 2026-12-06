import { getTranslations } from "next-intl/server";
import { Plug } from "lucide-react";
import { PublicShell } from "@/components/site/public-shell";

export default async function IntegrationsLayout({ children }: LayoutProps<"/integrations">) {
  const t = await getTranslations("integrations");
  return (
    <PublicShell
      section={{ href: "/integrations", label: t("title"), icon: Plug, navLabel: t("navLabel") }}
    >
      {children}
    </PublicShell>
  );
}
