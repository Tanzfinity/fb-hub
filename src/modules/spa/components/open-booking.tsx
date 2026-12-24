"use client";

import { useEffect } from "react";
import { useRouter } from "next/navigation";

/**
 * Opens the new booking form for links that only name its place (`/spa/diary#spa-book`, from the
 * department pages): the server does not see the part after #, so the address gets `book=1` here.
 */
export function OpenBookingFromHash({ href }: { href: string }) {
  const router = useRouter();
  useEffect(() => {
    const open = () => {
      if (window.location.hash === "#spa-book") router.replace(href);
    };
    open();
    window.addEventListener("hashchange", open);
    return () => window.removeEventListener("hashchange", open);
  }, [href, router]);
  return null;
}
