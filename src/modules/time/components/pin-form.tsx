import { getTranslations } from "next-intl/server";
import { ActionForm } from "@/components/forms/action-form";
import { SubmitButton } from "@/components/forms/submit-button";
import { Input, Label } from "@/components/ui/form-controls";
import { setClockPin } from "../actions";

/** Your personal PIN for the property tablet. */
export async function PinForm({ orgSlug, hasPin }: { orgSlug: string; hasPin: boolean }) {
  const t = await getTranslations("time.pin");
  return (
    <ActionForm action={setClockPin} className="grid gap-4 sm:grid-cols-2">
      <input type="hidden" name="orgSlug" value={orgSlug} />
      <p className="text-muted-foreground text-sm sm:col-span-2">
        {hasPin ? t("hasPin") : t("noPin")}
      </p>
      <div className="flex flex-col gap-2">
        <Label htmlFor="clock-pin">{t("pin")}</Label>
        <Input
          id="clock-pin"
          name="pin"
          type="password"
          inputMode="numeric"
          pattern="\d{4,6}"
          maxLength={6}
          autoComplete="new-password"
          required
        />
      </div>
      <div className="flex flex-col gap-2">
        <Label htmlFor="clock-pin-confirm">{t("confirm")}</Label>
        <Input
          id="clock-pin-confirm"
          name="confirm"
          type="password"
          inputMode="numeric"
          pattern="\d{4,6}"
          maxLength={6}
          autoComplete="new-password"
          required
        />
      </div>
      <SubmitButton size="md" className="sm:justify-self-start">
        {hasPin ? t("change") : t("set")}
      </SubmitButton>
    </ActionForm>
  );
}
