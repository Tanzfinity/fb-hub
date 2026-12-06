import { getTranslations } from "next-intl/server";
import { Scale } from "lucide-react";
import { PublicShell } from "@/components/site/public-shell";

export default async function LegalLayout({ children }: LayoutProps<"/legal">) {
  const t = await getTranslations("legal");
  return (
    <PublicShell
      section={{ href: "/legal", label: t("nav.home"), icon: Scale, navLabel: t("nav.label") }}
    >
      {children}
    </PublicShell>
  );
}
