import Link from "next/link";
import { getTranslations } from "next-intl/server";
import { Logo } from "@/components/brand/logo";
import { Ribbon } from "@/components/brand/decor";

export default async function AuthLayout({ children }: { children: React.ReactNode }) {
  const t = await getTranslations("auth.panel");
  return (
    <div className="flex min-h-full flex-1">
      {/* Brand panel (desktop) */}
      <aside className="bg-ink text-ink-foreground relative hidden w-[44%] flex-col justify-between overflow-hidden p-12 lg:flex">
        <Ribbon className="right-0 bottom-0 h-2/3 w-3/4 opacity-90" />
        <Link href="/" aria-label="F&B Hub home" className="relative">
          <Logo />
        </Link>
        <div className="relative max-w-md">
          <h2 className="text-5xl leading-[1.05]">
            <span className="font-light">{t("titleLight")}</span>{" "}
            <span className="font-extrabold">
              {t("titleBold")} <span className="accent-word text-accent">{t("titleAccent")}</span>{" "}
              {t("titleEnd")}
            </span>
          </h2>
          <p className="text-ink-foreground/70 mt-5 text-lg">{t("body")}</p>
        </div>
      </aside>

      <div className="flex flex-1 flex-col items-center justify-center px-4 py-10 sm:py-16">
        <Link href="/" className="mb-8 lg:hidden" aria-label="F&B Hub home">
          <Logo />
        </Link>
        <main id="main" className="w-full max-w-md">
          {children}
        </main>
      </div>
    </div>
  );
}
