"use client";

import { useState } from "react";
import { useTranslations } from "next-intl";
import { ClientIdField } from "@/components/forms/client-id-field";
import { SubmitButton } from "@/components/forms/submit-button";
import { useKeptForm } from "@/components/forms/use-kept-form";
import { Button, buttonVariants } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { CheckboxTile } from "@/components/ui/checkbox-tile";
import { Alert } from "@/components/ui/feedback";
import { Field, Input, Select } from "@/components/ui/form-controls";
import Link from "@/components/ui/link";
import type { ActionResult } from "@/core/action-result";
import { addDays, formatDate } from "@/core/time";
import { CopyText } from "@/core/visitor/copy-text";
import { createDemo, newDemoLink } from "./actions";

export type ModuleOption = { key: string; name: string };
type Plan = { key: string; name: string; modules: string[] };

/** The link, once. No email service sends it, so the administrator passes it on. */
function LinkToCopy({ id, link }: { id: string; link: string }) {
  const t = useTranslations("platformAdmin.demos.link");
  return (
    <div role="status" className="flex flex-col gap-3">
      <CopyText id={`${id}-link`} label={t("label")} hint={t("hint")} value={link} />
      <p className="text-sm">{t("nothingSent")}</p>
    </div>
  );
}

const DAYS = [7, 14, 30];

export function CreateDemoForm({
  today,
  modules,
  plans,
  start,
  copiesFull,
}: {
  today: string;
  modules: ModuleOption[];
  plans: Plan[];
  /** From an access request, or empty. */
  start: { request?: string; business?: string; contact?: string; email?: string };
  copiesFull: boolean;
}) {
  const t = useTranslations("platformAdmin.demos");
  const { state, formAction, formRef } = useKeptForm<ActionResult>(createDemo, {});
  const [kind, setKind] = useState<"own" | "sample">("own");
  const [days, setDays] = useState("14");
  const [plan, setPlan] = useState("");
  const count = Number(days);
  const lastDay =
    Number.isInteger(count) && count >= 1 && count <= 365 ? addDays(today, count) : "";
  const ticked = plans.find((p) => p.key === plan)?.modules;

  if (state.status === "success" && state.link)
    return (
      <Card>
        <CardHeader>
          <CardTitle>{t("create.readyTitle")}</CardTitle>
        </CardHeader>
        <CardContent className="flex flex-col gap-4">
          <LinkToCopy id="new" link={state.link} />
          {kind === "sample" ? <p className="text-sm">{t("create.sampleWait")}</p> : null}
          <Link href="/admin/demos" className={buttonVariants({ className: "self-start" })}>
            {t("create.toList")}
          </Link>
        </CardContent>
      </Card>
    );

  return (
    <form ref={formRef} action={formAction} className="flex flex-col gap-6">
      <ClientIdField />
      <input type="hidden" name="request" value={start.request ?? ""} />
      <input type="hidden" name="lastDay" value={lastDay} />
      <Card>
        <CardHeader>
          <CardTitle>{t("create.who")}</CardTitle>
        </CardHeader>
        <CardContent className="grid gap-4 sm:grid-cols-2">
          <div className="sm:col-span-2">
            <Field id="demo-business" label={t("create.business")}>
              <Input
                name="business"
                required
                minLength={2}
                maxLength={120}
                defaultValue={start.business}
              />
            </Field>
          </div>
          <Field id="demo-contact" label={t("create.contact")}>
            <Input
              name="contact"
              required
              minLength={2}
              maxLength={120}
              defaultValue={start.contact}
            />
          </Field>
          <Field id="demo-email" label={t("create.email")}>
            <Input name="email" type="email" required maxLength={254} defaultValue={start.email} />
          </Field>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>{t("create.what")}</CardTitle>
        </CardHeader>
        <CardContent className="flex flex-col gap-5">
          <fieldset>
            <legend className="mb-2 text-sm font-medium">{t("create.kind")}</legend>
            <div className="grid gap-2 sm:grid-cols-2">
              {(["own", "sample"] as const).map((k) => (
                <label
                  key={k}
                  className="border-input bg-surface has-checked:border-primary has-checked:bg-tint has-focus-visible:outline-ring flex min-h-12 cursor-pointer items-start gap-3 rounded-sm border-[1.5px] p-3 has-focus-visible:outline-2 has-disabled:cursor-not-allowed has-disabled:opacity-60"
                >
                  <input
                    type="radio"
                    name="kind"
                    value={k}
                    checked={kind === k}
                    data-controlled={kind === k}
                    onChange={() => setKind(k)}
                    disabled={k === "sample" && copiesFull}
                    aria-describedby={`demo-kind-${k}`}
                    className="accent-primary mt-0.5 size-5 shrink-0"
                  />
                  <span className="flex flex-col gap-0.5 text-sm">
                    <span className="font-medium">{t(`kinds.${k}`)}</span>
                    <span id={`demo-kind-${k}`} className="text-muted-foreground">
                      {t(k === "sample" && copiesFull ? "create.copiesFull" : `kindHints.${k}`)}
                    </span>
                  </span>
                </label>
              ))}
            </div>
          </fieldset>

          <div className="flex flex-col gap-2">
            <div className="flex flex-wrap items-end gap-2">
              <div className="w-28">
                <Field id="demo-days" label={t("create.days")}>
                  <Input
                    type="number"
                    inputMode="numeric"
                    min={1}
                    max={365}
                    required
                    value={days}
                    onChange={(e) => setDays(e.target.value)}
                  />
                </Field>
              </div>
              {DAYS.map((d) => (
                <Button
                  key={d}
                  type="button"
                  variant="secondary"
                  aria-pressed={days === String(d)}
                  onClick={() => setDays(String(d))}
                >
                  {t("create.daysChoice", { days: d })}
                </Button>
              ))}
            </div>
            <p role="status" className="text-sm font-medium">
              {lastDay ? t("create.lastDay", { date: formatDate(lastDay) }) : t("errors.lastDay")}
            </p>
          </div>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>{t("create.modules")}</CardTitle>
        </CardHeader>
        <CardContent className="flex flex-col gap-4">
          {plans.length > 0 ? (
            <div className="max-w-sm">
              <Field id="demo-plan" label={t("create.plan")}>
                <Select value={plan} onChange={(e) => setPlan(e.target.value)}>
                  <option value="">{t("create.allModules")}</option>
                  {plans.map((p) => (
                    <option key={p.key} value={p.key}>
                      {p.name}
                    </option>
                  ))}
                </Select>
              </Field>
            </div>
          ) : null}
          <ModuleTicks key={plan} modules={modules} ticked={ticked} />
        </CardContent>
      </Card>

      {state.status === "error" ? (
        <Alert tone="danger" key={state.at}>
          {state.message}
        </Alert>
      ) : null}
      <SubmitButton className="self-start">{t("create.submit")}</SubmitButton>
    </form>
  );
}

/** Every module, ticked unless `ticked` names some. */
export function ModuleTicks({ modules, ticked }: { modules: ModuleOption[]; ticked?: string[] }) {
  const t = useTranslations("platformAdmin.demos.create");
  return (
    <fieldset className="flex flex-col gap-2">
      <legend className="text-muted-foreground mb-2 text-sm">{t("modulesHint")}</legend>
      <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
        {modules.map((m) => (
          <CheckboxTile
            key={m.key}
            name="modules"
            value={m.key}
            label={m.name}
            defaultChecked={!ticked || ticked.includes(m.key)}
          />
        ))}
      </div>
    </fieldset>
  );
}

export function NewLinkForm({ demo }: { demo: string }) {
  const t = useTranslations("platformAdmin.demos.link");
  const { state, formAction, formRef } = useKeptForm<ActionResult>(newDemoLink, {});
  return (
    <form ref={formRef} action={formAction} className="flex flex-col gap-3">
      <input type="hidden" name="demo" value={demo} />
      {state.status === "error" ? (
        <Alert tone="danger" key={state.at}>
          {state.message}
        </Alert>
      ) : null}
      {state.link ? (
        <LinkToCopy key={state.at} id={demo} link={state.link} />
      ) : (
        <>
          <p className="text-muted-foreground text-sm">{t("newHint")}</p>
          <SubmitButton size="sm" variant="secondary" className="self-start">
            {t("new")}
          </SubmitButton>
        </>
      )}
    </form>
  );
}
