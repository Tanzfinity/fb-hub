"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { ChangeHere } from "@/components/site/change-here";
import { ActionForm } from "@/components/forms/action-form";
import { SubmitButton } from "@/components/forms/submit-button";
import { Input, Label, Select, Textarea } from "@/components/ui/form-controls";
import { formatDate } from "@/core/time";
import { leaveYearNote } from "@/modules/rota/entitlement";
import { requestLeave } from "../actions";
import { ChoiceTiles } from "./choice-tiles";

export type RequestableType = {
  id: string;
  name: string;
  needsApproval: boolean;
  usesAllowance: boolean;
  reasonRequired: boolean;
  reasonPrompt: string | null;
  /** Unpaid types are labelled "Not paid". */
  notPaid?: boolean;
};

/** Staff: ask for holiday or another type of leave, for whole days or part of one day. */
export function LeaveRequestForm({
  orgSlug,
  today,
  types,
  defaultTypeId,
  closeHref,
  typesHref,
  leaveYear,
}: {
  orgSlug: string;
  today: string;
  types: RequestableType[];
  defaultTypeId: string;
  /** The page without the form: where a sent request goes, so the form closes. */
  closeHref: string;
  /** Where the types are chosen, for whoever may choose them. */
  typesHref?: string;
  /** The current leave year, for someone with a holiday balance. */
  leaveYear?: { from: string; to: string } | null;
}) {
  const t = useTranslations("requests.leaveForm");
  const th = useTranslations("holiday");
  const router = useRouter();
  const [typeId, setTypeId] = useState(defaultTypeId);
  const [span, setSpan] = useState<"whole" | "part">("whole");
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const type = types.find((x) => x.id === typeId);

  const end = span === "whole" && to > from ? to : from;
  const later =
    from && leaveYear && type?.usesAllowance
      ? leaveYearNote({ startsOn: from, endsOn: end }, leaveYear)
      : null;

  if (!types.length)
    return typesHref ? (
      <ChangeHere link={t("openTypes")} href={typesHref}>
        {t("noTypesYou")}
      </ChangeHere>
    ) : (
      <p className="text-muted-foreground text-sm">{t("noTypes")}</p>
    );
  return (
    <ActionForm
      action={requestLeave}
      className="grid gap-4 sm:grid-cols-2"
      onSuccess={() => router.replace(closeHref, { scroll: false })}
    >
      <input type="hidden" name="orgSlug" value={orgSlug} />
      <input type="hidden" name="partDay" value={span} />
      <div className="flex flex-col gap-2 sm:col-span-2">
        <Label htmlFor="lr-type">{t("type")}</Label>
        <Select
          id="lr-type"
          name="typeId"
          required
          value={typeId}
          onChange={(e) => setTypeId(e.target.value)}
          aria-describedby="lr-type-hint"
        >
          {types.map((k) => (
            <option key={k.id} value={k.id}>
              {k.notPaid ? `${k.name} (${t("notPaid")})` : k.name}
            </option>
          ))}
        </Select>
        <p id="lr-type-hint" className="text-muted-foreground text-xs">
          {[
            type?.notPaid ? t("notPaidHint") : null,
            type?.needsApproval ? t("needsApproval") : t("noApproval"),
            type?.usesAllowance ? t("usesAllowance") : t("noAllowance"),
          ]
            .filter(Boolean)
            .join(" ")}
        </p>
      </div>
      <ChoiceTiles
        name="span"
        legend={t("span")}
        className="sm:col-span-2"
        value={span}
        onChange={(v) => setSpan(v as "whole" | "part")}
        options={[
          { value: "whole", label: t("wholeDays") },
          { value: "part", label: t("partDay") },
        ]}
      />
      <div className="flex flex-col gap-2">
        <Label htmlFor="lr-from">{span === "part" ? t("date") : t("from")}</Label>
        <Input
          id="lr-from"
          name="startsOn"
          type="date"
          required
          min={today}
          value={from}
          onChange={(e) => setFrom(e.target.value)}
        />
      </div>
      {span === "whole" ? (
        <div className="flex flex-col gap-2">
          <Label htmlFor="lr-to">{t("to")}</Label>
          <Input
            id="lr-to"
            name="endsOn"
            type="date"
            required
            min={from || today}
            value={to}
            onChange={(e) => setTo(e.target.value)}
          />
        </div>
      ) : (
        <div className="grid grid-cols-2 gap-3">
          <div className="flex flex-col gap-2">
            <Label htmlFor="lr-start">{t("startTime")}</Label>
            <Input id="lr-start" name="start" type="time" required />
          </div>
          <div className="flex flex-col gap-2">
            <Label htmlFor="lr-end">{t("endTime")}</Label>
            <Input id="lr-end" name="end" type="time" required />
          </div>
        </div>
      )}
      <p role="status" className={later ? "text-sm sm:col-span-2" : "sr-only"}>
        {later ? th(`countsIn.${later.part}`, { from: formatDate(later.from) }) : ""}
      </p>
      <div className="flex flex-col gap-2 sm:col-span-2">
        <Label htmlFor="lr-note">
          {type?.reasonRequired ? t("reason") : t("note")}
          {type?.reasonRequired ? null : (
            <span className="text-muted-foreground ml-1 font-normal">({t("optional")})</span>
          )}
        </Label>
        <Textarea
          id="lr-note"
          name="note"
          maxLength={300}
          rows={2}
          required={type?.reasonRequired}
          aria-describedby="lr-note-hint"
        />
        <p id="lr-note-hint" className="text-muted-foreground text-xs">
          {type?.reasonRequired && type.reasonPrompt ? `${type.reasonPrompt} ` : ""}
          {t("noteHint")}
        </p>
      </div>
      <SubmitButton size="md" className="sm:justify-self-start">
        {t("submit")}
      </SubmitButton>
    </ActionForm>
  );
}
