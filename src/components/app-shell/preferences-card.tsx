"use client";

import { useTranslations } from "next-intl";
import { LogOut } from "lucide-react";
import { Card } from "@/components/ui/card";
import { LIST_ICON_TONE } from "@/components/ui/list-row";
import { SignOutForm } from "@/components/push/sign-out-form";
import { cn } from "@/lib/utils";
import { ThemeSwitch } from "./theme-switch";

/** The theme choice for this device and signing out, at the end of the More and Me pages. */
export function PreferencesCard() {
  const tc = useTranslations("common");
  return (
    <Card className="flex flex-col gap-2 p-(--card-pad)">
      <ThemeSwitch />
      <SignOutForm>
        <button
          type="submit"
          className="text-foreground hover:bg-surface-muted flex min-h-12 w-full items-center gap-3 rounded-full px-1.5 text-sm font-semibold sm:text-[15px]"
        >
          <span
            className={cn(
              "inline-flex size-9 shrink-0 items-center justify-center rounded-full [&_svg]:size-4",
              LIST_ICON_TONE.neutral,
            )}
          >
            <LogOut aria-hidden />
          </span>
          {tc("signOut")}
        </button>
      </SignOutForm>
    </Card>
  );
}
