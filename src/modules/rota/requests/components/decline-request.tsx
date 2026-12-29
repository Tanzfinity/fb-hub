"use client";

import { useEffect, useId, useState } from "react";
import { useTranslations } from "next-intl";
import { SubmitButton } from "@/components/forms/submit-button";
import { Button, type ButtonProps } from "@/components/ui/button";
import { Label, Textarea } from "@/components/ui/form-controls";

/**
 * "Decline" inside a decision form. The first press asks "are you sure" and offers a reason, which
 * the person sees; only the second press declines. Works in a wrapping flex row: the question opens
 * on a line of its own. A note already typed in the same form is carried into the reason.
 */
export function DeclineRequest({
  label,
  name,
  size,
  className,
}: {
  label: string;
  /** Read out after the button: whose request it is. */
  name: string;
  size?: ButtonProps["size"];
  className?: string;
}) {
  const t = useTranslations("requests.decline");
  const id = useId();
  const [open, setOpen] = useState(false);
  const [reason, setReason] = useState("");
  useEffect(() => {
    if (open) document.getElementById(`${id}-reason`)?.focus();
  }, [open, id]);
  const toggle = (e: React.MouseEvent<HTMLButtonElement>) => {
    const note = e.currentTarget.form?.elements.namedItem("note");
    if (!open && !reason && note && "value" in note && typeof note.value === "string")
      setReason(note.value);
    setOpen(!open);
  };
  return (
    <>
      <Button
        id={`${id}-button`}
        type="button"
        variant="secondary"
        size={size ?? "lg"}
        className={className}
        aria-expanded={open}
        aria-controls={open ? id : undefined}
        onClick={toggle}
      >
        <span>
          {label}
          <span className="sr-only">, {name}</span>
        </span>
      </Button>
      {open ? (
        <div
          id={id}
          role="group"
          aria-labelledby={`${id}-ask`}
          className="border-border order-last flex basis-full flex-col gap-2 rounded-md border p-3 text-left"
        >
          <p id={`${id}-ask`} className="font-semibold">
            {t("ask")}
            <span className="sr-only"> {name}</span>
          </p>
          <Label htmlFor={`${id}-reason`}>{t("reason")}</Label>
          <Textarea
            id={`${id}-reason`}
            name="declineReason"
            maxLength={300}
            rows={2}
            value={reason}
            onChange={(e) => setReason(e.target.value)}
            aria-describedby={`${id}-hint`}
          />
          <p id={`${id}-hint`} className="text-muted-foreground text-sm">
            {t("hint")}
          </p>
          <div className="flex flex-wrap gap-2">
            <SubmitButton size="md" variant="destructive" name="decision" value="decline">
              {t("confirm")}
            </SubmitButton>
            <Button
              type="button"
              size="md"
              variant="ghost"
              onClick={() => {
                setOpen(false);
                document.getElementById(`${id}-button`)?.focus();
              }}
            >
              {t("cancel")}
            </Button>
          </div>
        </div>
      ) : null}
    </>
  );
}
