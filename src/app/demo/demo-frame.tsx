import Link from "next/link";
import { Logo } from "@/components/brand/logo";
import { PublicFooter } from "@/components/legal/public-footer";

/** The plain frame of the public demo pages: the logo, one card, the footer. */
export function DemoFrame({ children }: { children: React.ReactNode }) {
  return (
    <div
      data-look="sunrise-colours"
      className="brand-navy bg-background flex min-h-full flex-1 flex-col items-center px-4 py-10 sm:py-16"
    >
      <Link href="/" className="mb-8" aria-label="Taventra Hub home">
        <Logo />
      </Link>
      <main id="main" className="w-full max-w-xl">
        {children}
      </main>
      <PublicFooter className="mt-10 w-full max-w-xl" />
    </div>
  );
}
