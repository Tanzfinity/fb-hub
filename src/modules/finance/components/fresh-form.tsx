"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { ActionForm } from "@/components/forms/action-form";
import { Button } from "@/components/ui/button";
import { PAGE_IS_OLD } from "../links";

/**
 * A form that is refused when somebody changed the same thing after the page was opened. What was chosen here stays until the
 * person asks for the page as it is now; without that, every new try would be refused again.
 */
export function FreshForm({ action, children, ...form }: React.ComponentProps<typeof ActionForm>) {
  const t = useTranslations("finance.links");
  const router = useRouter();
  const [old, setOld] = useState(false);
  return (
    <ActionForm
      {...form}
      action={async (state, fd) => {
        const result = await action(state, fd);
        setOld(result.data === PAGE_IS_OLD);
        return result;
      }}
    >
      {old ? (
        <Button
          type="button"
          size="md"
          variant="secondary"
          className="self-start"
          onClick={() => router.refresh()}
        >
          {t("showNow")}
        </Button>
      ) : null}
      {children}
    </ActionForm>
  );
}
