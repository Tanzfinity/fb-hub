"use client";

import { useTranslations } from "next-intl";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { SignOutForm } from "@/components/push/sign-out-form";
import { ThemeSwitch } from "./theme-switch";

/** The theme choice for this device and signing out, at the end of the More and Me pages. */
export function PreferencesCard() {
  const tc = useTranslations("common");
  return (
    <Card className="flex flex-col gap-4 p-(--card-pad)">
      <ThemeSwitch />
      <SignOutForm>
        <Button type="submit" variant="secondary">
          {tc("signOut")}
        </Button>
      </SignOutForm>
    </Card>
  );
}
