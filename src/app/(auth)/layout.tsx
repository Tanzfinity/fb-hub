import Link from "next/link";
import { Logo } from "@/components/brand/logo";
import { ForgetNeeds } from "@/components/app-shell/forget-needs";
import { PublicFooter } from "@/components/legal/public-footer";
import { BrandPanel } from "./brand-panel";

/**
 * Sign-in, sign-up, password and request-access pages (owner-approved board, 09/12/2026):
 * the form on a plain surface on the left, the dark brand panel on the right from 1024 px.
 * Cards inside the form column sit flat on the surface.
 */
export default function AuthLayout({ children }: { children: React.ReactNode }) {
  return (
    <div data-look="sunrise-colours" className="bg-surface flex min-h-full flex-1">
      <ForgetNeeds />
      <div className="flex min-w-0 flex-1 flex-col px-4 py-8 sm:px-10 lg:max-w-[640px] lg:flex-none lg:basis-[46%] lg:px-16 xl:px-20">
        <Link href="/" aria-label="Taventra Hub home" className="self-start">
          <Logo />
        </Link>
        <main
          id="main"
          className="my-auto w-full max-w-[420px] py-10 [&_[data-slot=card]]:flex [&_[data-slot=card]]:flex-col [&_[data-slot=card]]:gap-7 [&_[data-slot=card]]:rounded-none [&_[data-slot=card]]:border-0 [&_[data-slot=card]]:bg-transparent [&_[data-slot=card]]:shadow-none [&_[data-slot=card]]:[--card-pad:0px]"
        >
          {children}
        </main>
        <PublicFooter className="w-full max-w-[420px]" />
      </div>
      <aside className="sticky top-0 hidden h-dvh min-w-0 flex-1 p-3.5 lg:block">
        <BrandPanel />
      </aside>
    </div>
  );
}
