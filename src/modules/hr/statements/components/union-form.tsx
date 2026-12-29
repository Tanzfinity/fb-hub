"use client";

import { useState } from "react";
import { useTranslations } from "next-intl";
import { ActionForm } from "@/components/forms/action-form";
import { SubmitButton } from "@/components/forms/submit-button";
import { Button } from "@/components/ui/button";
import { Field, Input, Select, Textarea } from "@/components/ui/form-controls";
import { saveUnionDetails } from "../actions";
import type { StatementList, Union } from "../types";

const EMPTY: Union = { name: "", covers: "", email: "", phone: "", address: "" };

function Unions({
  prefix,
  question,
  start,
}: {
  prefix: "union" | "access";
  question: string;
  start: Union[];
}) {
  const t = useTranslations("hr.union.form");
  const [on, setOn] = useState(start.length ? "yes" : "no");
  const [rows, setRows] = useState(() =>
    (start.length ? start : [EMPTY]).map((u, i) => ({ ...u, id: i })),
  );
  const id = (r: { id: number }, k: string) => `${prefix}-${k}-${r.id}`;
  return (
    <div className="flex flex-col gap-4">
      <Field id={`${prefix}-on`} label={question}>
        <Select
          name={prefix === "union" ? "recognised" : "access"}
          value={on}
          onChange={(e) => setOn(e.target.value)}
        >
          <option value="no">{t("no")}</option>
          <option value="yes">{t("yes")}</option>
        </Select>
      </Field>
      {on === "yes"
        ? rows.map((r, i) => (
            <fieldset
              key={r.id}
              className="border-border grid gap-4 border-l-2 pl-4 md:grid-cols-2"
            >
              <legend className="mb-2 font-bold">{t("union", { n: i + 1 })}</legend>
              <Field id={id(r, "name")} label={t("name")}>
                <Input name={`${prefix}_name`} required maxLength={160} defaultValue={r.name} />
              </Field>
              {prefix === "union" ? (
                <Field id={id(r, "covers")} label={t("covers")} hint={t("coversHint")}>
                  <Textarea
                    name="union_covers"
                    required
                    rows={2}
                    maxLength={600}
                    defaultValue={r.covers}
                  />
                </Field>
              ) : null}
              <Field id={id(r, "email")} label={t("email")}>
                <Input
                  name={`${prefix}_email`}
                  type="email"
                  maxLength={200}
                  defaultValue={r.email}
                />
              </Field>
              <Field id={id(r, "phone")} label={t("phone")}>
                <Input name={`${prefix}_phone`} type="tel" maxLength={40} defaultValue={r.phone} />
              </Field>
              <Field id={id(r, "address")} label={t("address")}>
                <Input name={`${prefix}_address`} maxLength={300} defaultValue={r.address} />
              </Field>
              {rows.length > 1 ? (
                <Button
                  type="button"
                  variant="ghost"
                  className="self-end justify-self-start px-3"
                  onClick={() => setRows(rows.filter((x) => x.id !== r.id))}
                >
                  {t("remove", { n: i + 1 })}
                </Button>
              ) : null}
            </fieldset>
          ))
        : null}
      {on === "yes" ? (
        <>
          <p className="text-muted-foreground text-sm">{t("contacts")}</p>
          {rows.length < 20 ? (
            <Button
              type="button"
              variant="secondary"
              className="self-start"
              onClick={() =>
                setRows([...rows, { ...EMPTY, id: Math.max(...rows.map((r) => r.id)) + 1 }])
              }
            >
              {t("add")}
            </Button>
          ) : null}
        </>
      ) : null}
    </div>
  );
}

/** What the business adds to the statement: its name and its unions. Never who belongs to one. */
export function UnionForm({
  orgSlug,
  employer,
  edition,
}: {
  orgSlug: string;
  employer: string;
  edition: StatementList["edition"];
}) {
  const t = useTranslations("hr.union.form");
  return (
    <ActionForm action={saveUnionDetails} className="flex flex-col gap-6">
      <input type="hidden" name="orgSlug" value={orgSlug} />
      <input type="hidden" name="seen" value={edition?.number ?? 0} />
      <div className="grid gap-4 md:grid-cols-2">
        <Field id="u-employer" label={t("employer")} hint={t("employerHint")}>
          <Input
            name="employer"
            required
            minLength={2}
            maxLength={160}
            defaultValue={edition?.employer ?? employer}
          />
        </Field>
        {edition ? (
          <Field id="u-changed" label={t("changedOn")} hint={t("changedOnHint")}>
            <Input name="changedOn" type="date" />
          </Field>
        ) : null}
      </div>
      <Unions prefix="union" question={t("recognised")} start={edition?.unions ?? []} />
      <Unions prefix="access" question={t("access")} start={edition?.access_unions ?? []} />
      <p className="text-muted-foreground text-sm">{t("neverAsk")}</p>
      <SubmitButton className="self-start max-md:w-full">{t("save")}</SubmitButton>
    </ActionForm>
  );
}
