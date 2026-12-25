"use client";

import { useKeptForm } from "@/components/forms/use-kept-form";
import { useTranslations } from "next-intl";
import { Eye } from "lucide-react";
import { Button } from "@/components/ui/button";
import type { ActionResult } from "@/core/action-result";
import { revealNi } from "../actions";

/** Shows the full National Insurance number on request. Each reveal is logged. */
export function RevealNi({ orgSlug, membershipId }: { orgSlug: string; membershipId: string }) {
  const t = useTranslations("hr.personal");
  const { state, formAction: action, pending, formRef } = useKeptForm<ActionResult>(revealNi, {});
  if (state.status === "success" && state.value) {
    return (
      <span className="font-mono font-semibold" data-testid="ni-full">
        {state.value}
      </span>
    );
  }
  return (
    <form ref={formRef} action={action} className="inline">
      <input type="hidden" name="orgSlug" value={orgSlug} />
      <input type="hidden" name="membershipId" value={membershipId} />
      <Button type="submit" variant="link" size="sm" className="h-auto px-0" disabled={pending}>
        <Eye aria-hidden />
        {t("reveal")}
      </Button>
      {state.status === "error" && state.message ? (
        <span className="text-danger ml-2 text-sm" role="alert">
          {state.message}
        </span>
      ) : null}
    </form>
  );
}
