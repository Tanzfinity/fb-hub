"use client";

import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { Button } from "@/components/ui/button";
import { carryWords } from "@/modules/hr/cases/carry";

/** Takes the person's own words to Speak up. They stay in this page's memory: not sent, kept or in the address. */
export function ToSpeakUp({ orgSlug, words }: { orgSlug: string; words: string }) {
  const t = useTranslations("hr.listening.ask");
  const router = useRouter();
  return (
    <Button
      type="button"
      variant="secondary"
      onClick={() => {
        carryWords(words);
        router.push(`/app/${orgSlug}/me/speak-up`);
      }}
    >
      {t("toSpeakUp")}
    </Button>
  );
}
