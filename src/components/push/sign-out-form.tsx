"use client";

import { unstable_rethrow } from "next/navigation";
import { tellStuck } from "@/lib/stuck";
import type { ReactNode } from "react";
import { signOut } from "@/app/(auth)/actions";

/**
 * Sign-out that also stops this device's push notifications, so on a shared
 * tablet the next person never sees the previous person's alerts. The
 * browser's subscription is cancelled here; its stored row is deleted by the
 * server action before the session ends.
 */
export function SignOutForm({ className, children }: { className?: string; children: ReactNode }) {
  return (
    <form
      className={className}
      action={async () => {
        const fd = new FormData();
        try {
          const reg = await navigator.serviceWorker?.getRegistration("/");
          const sub = await reg?.pushManager.getSubscription();
          if (sub) {
            fd.set("pushEndpoint", sub.endpoint);
            await sub.unsubscribe();
          }
        } catch {
          // No service worker or push support: nothing to clean up.
        }
        try {
          await signOut(fd);
        } catch (error) {
          unstable_rethrow(error); // to the sign-in page
          // Signed out already, or a page from before a release: loading it again is the way on.
          if (!tellStuck(error)) throw error;
          window.location.reload();
        }
      }}
    >
      {children}
    </form>
  );
}
