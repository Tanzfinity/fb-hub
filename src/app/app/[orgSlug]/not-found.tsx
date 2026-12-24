import { getTranslations } from "next-intl/server";
import { Button } from "@/components/ui/button";
import Link from "@/components/ui/link";

/** "Page not found" inside the workspace: the menus stay, and Home is their own Home. */
export default async function WorkspaceNotFound() {
  const t = await getTranslations("errors");
  return (
    <div className="flex flex-1 flex-col items-center justify-center gap-6 px-4 py-16 text-center">
      <h1 className="text-3xl font-extrabold">{t("notFoundTitle")}</h1>
      <p className="text-muted-foreground max-w-md">{t("notFoundBody")}</p>
      <Button asChild>
        <Link href="/app">{t("goHome")}</Link>
      </Button>
    </div>
  );
}
