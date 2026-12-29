"use client";

import { useTranslations } from "next-intl";
import { Button } from "@/components/ui/button";

/** Leaves at once. The next page is loaded afresh in place of this one: what was typed is gone and Back doesn't return here. */
export function LeavePage({ href }: { href: string }) {
  const t = useTranslations("hr.speakUp");
  return (
    <Button type="button" variant="secondary" onClick={() => window.location.replace(href)}>
      {t("leave")}
    </Button>
  );
}
