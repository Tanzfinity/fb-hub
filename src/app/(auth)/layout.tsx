import Image from "next/image";
import Link from "next/link";
import { getTranslations } from "next-intl/server";
import { Logo } from "@/components/brand/logo";
import { PublicFooter } from "@/components/legal/public-footer";
// Photos: Unsplash (unsplash.com/license — free for commercial use). See public/auth/CREDITS.md.
import chefPlating from "../../../public/auth/chef-plating.jpg";
import chefPass from "../../../public/auth/chef-pass.jpg";
import hotelRoom from "../../../public/auth/hotel-room.jpg";
import restaurant from "../../../public/auth/restaurant.jpg";
import phoneShot from "../../../public/marketing/screens/overview-phone.webp";

const photo = "h-full w-full rounded-xl object-cover shadow-lg";

export default async function AuthLayout({ children }: { children: React.ReactNode }) {
  const t = await getTranslations("auth.panel");
  return (
    <div className="flex min-h-full flex-1">
      {/* Brand panel (desktop): real hospitality photos and the app on a phone. */}
      <aside className="bg-panel text-panel-foreground sticky top-0 hidden h-dvh w-[44%] flex-col gap-6 overflow-hidden p-10 [--ring:var(--accent)] lg:flex xl:gap-8 xl:p-12">
        <div
          className="pointer-events-none absolute -top-40 -right-40 size-[32rem] rounded-full bg-[radial-gradient(circle,rgb(28_155_145/0.25),transparent_65%)]"
          aria-hidden
        />
        <Link href="/" aria-label="Taventra Hub home" className="relative">
          <Logo tone="onDark" />
        </Link>

        <div className="flex min-h-0 flex-1 items-center" aria-hidden>
          <div className="relative h-full max-h-[620px] w-full">
            <div className="grid h-full grid-cols-5 grid-rows-6 gap-3">
              <div className="col-span-3 row-span-4">
                <Image src={chefPlating} alt="" sizes="22vw" priority className={photo} />
              </div>
              <div className="col-span-2 row-span-3">
                <Image src={hotelRoom} alt="" sizes="15vw" className={photo} />
              </div>
              <div className="col-span-2 row-span-3">
                <Image src={restaurant} alt="" sizes="15vw" className={photo} />
              </div>
              <div className="col-span-3 row-span-2">
                <Image src={chefPass} alt="" sizes="22vw" className={`${photo} object-[50%_70%]`} />
              </div>
            </div>
            <div className="absolute right-[-3%] bottom-[-3%] aspect-[390/760] h-[64%] max-h-[380px] rounded-[1.8rem] border-[6px] border-[#0b1420] bg-[#0b1420] shadow-2xl">
              <Image
                src={phoneShot}
                alt=""
                sizes="200px"
                className="block h-full w-full rounded-[1.4rem] object-cover object-top"
              />
            </div>
          </div>
        </div>

        <div className="relative max-w-md">
          <h2 className="text-4xl leading-[1.05] xl:text-5xl">
            <span className="font-light">{t("titleLight")}</span>{" "}
            <span className="font-extrabold">
              {t("titleBold")} <span className="accent-word text-accent">{t("titleAccent")}</span>{" "}
              {t("titleEnd")}
            </span>
          </h2>
          <p className="text-panel-foreground/70 mt-4 text-lg">{t("body")}</p>
        </div>
      </aside>

      <div className="flex flex-1 flex-col items-center justify-center px-4 py-10 sm:py-16">
        <Link href="/" className="mb-8 lg:hidden" aria-label="Taventra Hub home">
          <Logo />
        </Link>
        <main id="main" className="w-full max-w-md">
          {children}
        </main>
        <PublicFooter className="mt-10 w-full max-w-md" />
      </div>
    </div>
  );
}
