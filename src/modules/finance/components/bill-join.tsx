"use client";

import { useTranslations } from "next-intl";
import { ActionForm } from "@/components/forms/action-form";
import { SubmitButton } from "@/components/forms/submit-button";
import { CheckboxTile } from "@/components/ui/checkbox-tile";
import { Field, Select } from "@/components/ui/form-controls";
import type { ActionResult } from "@/core/action-result";
import { formatPence } from "@/core/money";
import { formatDate } from "@/core/time";
import { joinable } from "../bill-check";
import { joinBill } from "../bill-check-actions";
import type { CreditToChase, Joins, OpenDelivery } from "../bill-load";

export type JoinFor = { supplier: string; place: string; line: string; credit: boolean };

/** Lines that never have a delivery. */
const NONE = ["wages", "employer_costs", "agency"];

/** The ticked boxes as one field each: what the actions read. */
export function joinFields(fd: FormData): void {
  for (const [box, field] of [
    ["delivery", "deliveries"],
    ["close", "closes"],
  ]) {
    if (fd.has(box) || fd.has(`${box}-shown`)) fd.set(field, JSON.stringify(fd.getAll(box)));
    fd.delete(box);
    fd.delete(`${box}-shown`);
  }
}

/** What a bill of this supplier can be for: nothing is shown when there is nothing to choose. */
export function JoinChoices({
  joins,
  of,
  chosen = [],
  id = "join",
}: {
  joins: Joins;
  of: JoinFor;
  /** Ticked to start with. */
  chosen?: string[];
  id?: string;
}) {
  const t = useTranslations("finance.bills.check");
  const tu = useTranslations("stock.units");
  const creditWords = (c: CreditToChase) =>
    t(c.part === "short" ? "creditShort" : "creditPrice", {
      item: c.item,
      quantity: c.quantity,
      unit: tu(c.unit as "kg"),
    });
  const deliveryWords = (d: OpenDelivery) =>
    [
      t("items", { n: d.lines - d.billed }),
      t("atPrice", { amount: formatPence(d.pence) }),
      d.reference,
      d.supplier === null && t("noSupplier"),
    ]
      .filter(Boolean)
      .join(", ");

  if (of.credit) {
    const credits = joinable(joins.credits, of.supplier, of.place);
    if (!credits.length) return null;
    return (
      <fieldset className="flex flex-col gap-3">
        <legend className="mb-2 font-semibold">{t("closes")}</legend>
        <input type="hidden" name="close-shown" value="1" />
        {credits.map((c) => (
          <CheckboxTile
            key={c.id}
            name="close"
            value={c.id}
            label={`${creditWords(c)}: ${formatPence(c.pence)}`}
            hint={t("askedOn", { day: formatDate(c.asked_on) })}
            defaultChecked={chosen.includes(c.id)}
          />
        ))}
      </fieldset>
    );
  }
  if (of.line === "repairs") {
    const repairs = joins.repairs.filter((r) => r.location_id === of.place);
    if (!repairs.length) return null;
    return (
      <Field id={`${id}-repair`} label={t("whichRepair")} hint={t("whichRepairHint")}>
        <Select name="repair" defaultValue={chosen[0] ?? ""}>
          <option value="">{t("noRepair")}</option>
          {repairs.map((r) => (
            <option key={r.job_id} value={r.job_id}>
              {[
                r.title,
                r.fixed_on && t("fixedOn", { day: formatDate(r.fixed_on) }),
                r.estimate_pence && t("estimate", { amount: formatPence(r.estimate_pence) }),
              ]
                .filter(Boolean)
                .join(", ")}
            </option>
          ))}
        </Select>
      </Field>
    );
  }
  const deliveries = NONE.includes(of.line)
    ? []
    : joinable(joins.deliveries, of.supplier, of.place);
  if (!deliveries.length) return null;
  return (
    <fieldset className="flex flex-col gap-3">
      <legend className="mb-2 font-semibold">{t("which")}</legend>
      <input type="hidden" name="delivery-shown" value="1" />
      {deliveries.map((d) => (
        <CheckboxTile
          key={d.batch_id}
          name="delivery"
          value={d.batch_id}
          label={t("delivered", { day: formatDate(d.at) })}
          hint={deliveryWords(d)}
          defaultChecked={chosen.includes(d.batch_id)}
        />
      ))}
    </fieldset>
  );
}

/** Joins a saved bill, on its own page. */
export function JoinForm({
  orgSlug,
  bill,
  joins,
  of,
  chosen,
}: {
  orgSlug: string;
  bill: { id: string; seen: string };
  joins: Joins;
  of: JoinFor;
  chosen?: string[];
}) {
  const t = useTranslations("finance.bills.check");
  async function join(state: ActionResult, fd: FormData) {
    joinFields(fd);
    return joinBill(state, fd);
  }
  return (
    <ActionForm action={join}>
      <input type="hidden" name="orgSlug" value={orgSlug} />
      <input type="hidden" name="bill" value={bill.id} />
      <input type="hidden" name="seen" value={bill.seen} />
      <JoinChoices joins={joins} of={of} chosen={chosen} id={`join-${bill.id}`} />
      <SubmitButton className="self-start">{t("join")}</SubmitButton>
    </ActionForm>
  );
}
