"use client";

// "Mark as confirmed" for a whole booking (and back again). The page decides whether to show it;
// the action and the database check the permission again.
import { useTranslations } from "next-intl";
import { ActionForm } from "@/components/forms/action-form";
import { SubmitButton } from "@/components/forms/submit-button";
import { cn } from "@/lib/utils";
import { confirmBookingAction } from "../diary-actions";

export type ConfirmButtonProps = {
  orgSlug: string;
  bookingId: string;
  /** Whether the booking is confirmed now (`confirmed_at` is set). */
  confirmed: boolean;
  /** Names the booking for screen readers when several buttons share a page. */
  name?: string;
  size?: "sm" | "md";
  className?: string;
  /** After a successful change, e.g. to close a dialog. */
  onSuccess?: () => void;
};

export function ConfirmButton({
  orgSlug,
  bookingId,
  confirmed,
  name,
  size = "md",
  className,
  onSuccess,
}: ConfirmButtonProps) {
  const t = useTranslations("spa.diaryForms.confirm");
  const label = t(confirmed ? "unmark" : "mark");
  return (
    <ActionForm
      action={confirmBookingAction}
      onSuccess={onSuccess}
      className={cn("gap-2", className)}
    >
      <input type="hidden" name="orgSlug" value={orgSlug} />
      <input type="hidden" name="bookingId" value={bookingId} />
      <input type="hidden" name="confirmed" value={confirmed ? "0" : "1"} />
      <SubmitButton
        size={size}
        // Small: one of many in a list, so it never competes with the page's main action.
        variant={confirmed || size === "sm" ? "secondary" : "primary"}
        className="self-start"
        aria-label={name ? t("named", { label, name }) : undefined}
      >
        {label}
      </SubmitButton>
    </ActionForm>
  );
}
