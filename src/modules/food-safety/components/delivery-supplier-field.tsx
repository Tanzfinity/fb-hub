"use client";

import { useEffect, useRef, useState } from "react";
import { useTranslations } from "next-intl";
import { Alert } from "@/components/ui/feedback";
import { Field, Input, Select, Textarea } from "@/components/ui/form-controls";
import { deliveryNeedsReason, supplierAttention } from "../suppliers/rules";
import type { SupplierStatus } from "../suppliers/rules";

export type DeliverySupplierOption = {
  id: string;
  name: string;
  status: SupplierStatus;
  docs: { expires_on: string | null }[];
};

const NEW = "__new";

/**
 * Supplier for a delivery check: picked from the supplier list (shared with Stock), or typed
 * when it is not on the list. A supplier that is not approved, or has an expired document,
 * shows a warning and asks for a reason; the delivery is never blocked (the database applies
 * the same rule and keeps the status at the time with the delivery).
 */
export function DeliverySupplierField({
  suppliers,
  today,
  canAddSupplier,
  listFailed = false,
}: {
  suppliers: DeliverySupplierOption[];
  today: string;
  /** Food safety managers: a typed name is added to the list (not assessed). */
  canAddSupplier: boolean;
  /** The list or its document dates did not load: say so, and leave room for a reason. */
  listFailed?: boolean;
}) {
  const t = useTranslations("foodSafety");
  const [choice, setChoice] = useState<string>(suppliers.length ? "" : NEW);
  const anchor = useRef<HTMLDivElement>(null);

  // Back to "choose" when the form resets after a save.
  useEffect(() => {
    const form = anchor.current?.closest("form");
    if (!form) return;
    const reset = () => setChoice(suppliers.length ? "" : NEW);
    form.addEventListener("reset", reset);
    return () => form.removeEventListener("reset", reset);
  }, [suppliers.length]);

  const picked = suppliers.find((s) => s.id === choice) ?? null;
  const pickedNeedsReason = picked ? deliveryNeedsReason(picked.status, picked.docs, today) : false;
  const needsReason = pickedNeedsReason || (choice === NEW && canAddSupplier && !listFailed);
  const statusLabel = (s: SupplierStatus) => t(`suppliers.statuses.${s}`).toLowerCase();

  let warning: string | null = null;
  if (picked && pickedNeedsReason) {
    const approved = picked.status === "approved" || picked.status === "conditional";
    warning = approved
      ? t("deliveries.expiredWarning", { name: picked.name })
      : t("deliveries.unapprovedWarning", {
          name: picked.name,
          status: statusLabel(picked.status),
        });
  } else if (choice === NEW && canAddSupplier && !listFailed) {
    warning = t("deliveries.newWarning");
  }

  return (
    <div ref={anchor} className="flex flex-col gap-4">
      {listFailed ? <Alert tone="danger">{t("deliveries.suppliersLoadFailed")}</Alert> : null}
      <input type="hidden" name="supplierId" value={picked?.id ?? ""} />
      <div className="grid gap-4 sm:grid-cols-2">
        {suppliers.length ? (
          <Field id="delivery-supplier-pick" label={t("deliveries.fields.supplierPick")}>
            <Select value={choice} onChange={(e) => setChoice(e.target.value)} required>
              <option value="" disabled>
                {t("deliveries.supplierChoose")}
              </option>
              {suppliers.map((s) => {
                const a = supplierAttention(
                  { status: s.status, review_due_on: null, docs: s.docs },
                  today,
                );
                return (
                  <option key={s.id} value={s.id}>
                    {s.status === "approved" && !a.expired
                      ? s.name
                      : t("deliveries.statusSuffix", {
                          name: s.name,
                          status:
                            a.expired && s.status === "approved"
                              ? t("deliveries.docExpiredShort")
                              : statusLabel(s.status),
                        })}
                  </option>
                );
              })}
              <option value={NEW}>{t("deliveries.supplierOther")}</option>
            </Select>
          </Field>
        ) : null}
        {choice === NEW ? (
          <Field
            id="delivery-supplier"
            label={t("deliveries.fields.supplierNew")}
            hint={canAddSupplier || listFailed ? undefined : t("deliveries.newRecorderHint")}
          >
            <Input name="supplierName" required minLength={2} maxLength={120} />
          </Field>
        ) : null}
      </div>
      {warning ? <Alert tone="warning">{warning}</Alert> : null}
      {/* The database still asks for a reason when it knows the supplier is not approved. */}
      {needsReason || listFailed ? (
        <Field
          id="delivery-unapproved-reason"
          label={t("deliveries.fields.unapprovedReason")}
          optionalLabel={needsReason ? undefined : t("optional")}
        >
          <Textarea
            name="unapprovedReason"
            required={needsReason}
            minLength={3}
            maxLength={500}
            className="min-h-20"
          />
        </Field>
      ) : null}
    </div>
  );
}
