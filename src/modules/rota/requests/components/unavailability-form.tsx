"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { ActionForm } from "@/components/forms/action-form";
import { SubmitButton } from "@/components/forms/submit-button";
import { Input, Label, Select, Textarea } from "@/components/ui/form-controls";
import { requestUnavailability } from "../actions";
import { ChoiceTiles } from "./choice-tiles";

/**
 * Staff: times they cannot work, on specific dates or every week. Never uses leave
 * allowance; approved at once unless the business asks managers to approve it.
 */
export function UnavailabilityForm({
  orgSlug,
  today,
  needsApproval,
  closeHref,
}: {
  orgSlug: string;
  today: string;
  needsApproval: boolean;
  /** The page without the form: where a sent request goes, so the form closes. */
  closeHref: string;
}) {
  const t = useTranslations("requests.unavailabilityForm");
  const tw = useTranslations("rota.weekdays");
  const router = useRouter();
  const [repeat, setRepeat] = useState<"once" | "weekly">("once");
  const [span, setSpan] = useState<"all" | "times">("all");
  const [from, setFrom] = useState("");

  return (
    <ActionForm
      action={requestUnavailability}
      className="grid gap-4 sm:grid-cols-2"
      onSuccess={() => router.replace(closeHref, { scroll: false })}
    >
      <input type="hidden" name="orgSlug" value={orgSlug} />
      <input type="hidden" name="allDay" value={span === "all" ? "on" : ""} />
      <p className="text-muted-foreground text-xs sm:col-span-2">
        {needsApproval ? t("needsApproval") : t("noApproval")} {t("noAllowance")}
      </p>
      <ChoiceTiles
        name="repeat"
        legend={t("repeat")}
        className="sm:col-span-2"
        value={repeat}
        onChange={(v) => setRepeat(v as "once" | "weekly")}
        options={[
          { value: "once", label: t("once") },
          { value: "weekly", label: t("weekly") },
        ]}
      />
      {repeat === "weekly" ? (
        <div className="flex flex-col gap-2 sm:col-span-2">
          <Label htmlFor="un-day">{t("weekday")}</Label>
          <Select id="un-day" name="weekday" defaultValue="1">
            {[1, 2, 3, 4, 5, 6, 7].map((d) => (
              <option key={d} value={d}>
                {tw(String(d))}
              </option>
            ))}
          </Select>
        </div>
      ) : null}
      <div className="flex flex-col gap-2">
        <Label htmlFor="un-from">
          {repeat === "once" ? t("from") : t("startsOn")}
          {repeat === "weekly" ? (
            <span className="text-muted-foreground ml-1 font-normal">({t("optional")})</span>
          ) : null}
        </Label>
        <Input
          id="un-from"
          name="from"
          type="date"
          min={today}
          required={repeat === "once"}
          value={from}
          onChange={(e) => setFrom(e.target.value)}
        />
      </div>
      <div className="flex flex-col gap-2">
        <Label htmlFor="un-to">
          {repeat === "once" ? t("to") : t("endsOn")}
          <span className="text-muted-foreground ml-1 font-normal">({t("optional")})</span>
        </Label>
        <Input id="un-to" name="to" type="date" min={from || today} />
      </div>
      <ChoiceTiles
        name="span"
        legend={t("span")}
        className="sm:col-span-2"
        value={span}
        onChange={(v) => setSpan(v as "all" | "times")}
        options={[
          { value: "all", label: t("allDay") },
          { value: "times", label: t("someHours") },
        ]}
      />
      {span === "times" ? (
        <div className="grid grid-cols-2 gap-3 sm:col-span-2">
          <div className="flex flex-col gap-2">
            <Label htmlFor="un-start">{t("notFrom")}</Label>
            <Input id="un-start" name="start" type="time" required />
          </div>
          <div className="flex flex-col gap-2">
            <Label htmlFor="un-end">{t("notUntil")}</Label>
            <Input id="un-end" name="end" type="time" required />
          </div>
        </div>
      ) : null}
      <div className="flex flex-col gap-2 sm:col-span-2">
        <Label htmlFor="un-note">
          {t("note")}
          <span className="text-muted-foreground ml-1 font-normal">({t("optional")})</span>
        </Label>
        <Textarea
          id="un-note"
          name="note"
          maxLength={300}
          rows={2}
          aria-describedby="un-note-hint"
        />
        <p id="un-note-hint" className="text-muted-foreground text-xs">
          {t("noteHint")}
        </p>
      </div>
      <SubmitButton size="md" className="sm:justify-self-start">
        {t("submit")}
      </SubmitButton>
    </ActionForm>
  );
}
