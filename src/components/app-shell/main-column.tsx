"use client";

import { usePathname } from "next/navigation";
import { cn } from "@/lib/utils";
import { isWideRoute } from "./wide-routes";

/**
 * The page column. Capped at 1280 px from 768 px up, except data-dense pages (see
 * `wide-routes.ts`), which use the full width beside the sidebar. The padding is the same
 * for both. A layout cannot read the path on the server, so this small client wrapper does.
 */
export function MainColumn({ children }: { children: React.ReactNode }) {
  const wide = isWideRoute(usePathname());
  return (
    <main
      id="main"
      className={cn(
        "mx-auto w-full max-w-6xl flex-1 px-4 py-6 pb-[calc(6.5rem+env(safe-area-inset-bottom))] sm:px-8 md:pt-8 md:pb-10",
        wide ? "md:max-w-none" : "md:max-w-[1280px]",
      )}
    >
      {children}
    </main>
  );
}
