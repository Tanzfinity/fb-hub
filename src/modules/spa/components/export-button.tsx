"use client";

import { useKeptForm } from "@/components/forms/use-kept-form";
import { useTranslations } from "next-intl";
import { Download } from "lucide-react";
import { SubmitButton } from "@/components/forms/submit-button";
import { Alert } from "@/components/ui/feedback";
import type { ActionResult } from "@/core/action-result";
import { exportBookingAction, exportConsultationAction } from "../actions";

/**
 * Downloads a guest's data as a JSON file for an access request. The server checks the
 * permission (and two-step sign-in for a consultation) and logs every export; nothing is kept
 * in the page after the download.
 */
export function ExportButton({
  orgSlug,
  kind,
  id,
  fileName,
}: {
  orgSlug: string;
  kind: "booking" | "consultation";
  id: string;
  fileName: string;
}) {
  const t = useTranslations("spa.export");
  const { state, formAction, formRef } = useKeptForm(
    async (_: ActionResult, fd: FormData): Promise<ActionResult> => {
      const r =
        kind === "booking"
          ? await exportBookingAction({}, fd)
          : await exportConsultationAction({}, fd);
      if (r.status === "success" && r.data) {
        const url = URL.createObjectURL(
          new Blob([JSON.stringify(r.data, null, 2)], { type: "application/json" }),
        );
        const a = document.createElement("a");
        a.href = url;
        a.download = fileName;
        a.click();
        // Safari cancels a download whose URL is revoked straight away.
        setTimeout(() => URL.revokeObjectURL(url), 1000);
        return { status: "success", message: t("done"), at: r.at };
      }
      return { status: r.status, message: r.message, at: r.at };
    },
    {},
  );
  return (
    <form ref={formRef} action={formAction} className="flex flex-col gap-2">
      <input type="hidden" name="orgSlug" value={orgSlug} />
      <input type="hidden" name={kind === "booking" ? "bookingId" : "appointmentId"} value={id} />
      {state.status === "error" && state.message ? (
        <Alert tone="danger" key={state.at}>
          {state.message}
        </Alert>
      ) : null}
      {state.status === "success" && state.message ? (
        <p className="text-muted-foreground text-sm" role="status" key={state.at}>
          {state.message}
        </p>
      ) : null}
      <SubmitButton size="md" variant="secondary" className="self-start">
        <Download aria-hidden />
        {t("button")}
      </SubmitButton>
    </form>
  );
}
