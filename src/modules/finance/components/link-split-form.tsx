"use client";

import { useRef, useState, useTransition } from "react";
import { useTranslations } from "next-intl";
import { SubmitButton } from "@/components/forms/submit-button";
import { useKeep } from "@/components/forms/use-keep";
import { Button } from "@/components/ui/button";
import { Alert } from "@/components/ui/feedback";
import { Field, Select } from "@/components/ui/form-controls";
import { FactRows } from "@/components/ui/open-row";
import type { Split } from "@/core/integrations/accounts/provider";
import { FreshForm } from "./fresh-form";
import { findSplits, saveSplit } from "../link-figure-actions";
import { startingPlaces } from "../link-compare";
import type { LinkReading } from "../link-read";

type Place = { id: string; name: string };
type How = "split" | "one" | "whole";

/** How a company's accounts are divided. What Xero can split by is asked when somebody chooses that, and only then. */
export function SplitForm({
  orgSlug,
  link,
  seen,
  places,
  saved,
}: {
  orgSlug: string;
  link: string;
  seen: string;
  /** The open properties of this company. */
  places: Place[];
  saved: Pick<LinkReading, "split" | "all_at">;
}) {
  const t = useTranslations("finance.links.figures.split");
  const [how, setHow] = useState<How>(saved.split ? "split" : saved.all_at ? "one" : "whole");
  const [splits, setSplits] = useState<Split[] | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [category, setCategory] = useState("");
  const [at, setAt] = useState<Record<string, string>>({});
  const [finding, start] = useTransition();
  const asked = useRef(false);
  const keep = useKeep();

  const take = (found: Split[], id: string) => {
    const one = found.find((s) => s.id === id);
    setCategory(one?.id ?? "");
    setAt(one ? startingPlaces(one, saved.split, places) : {});
  };
  const find = () => {
    asked.current = true;
    start(async () => {
      const fd = new FormData();
      fd.set("orgSlug", orgSlug);
      fd.set("link", link);
      const result = await keep(() => findSplits({}, fd), { repeatable: true });
      if (result.status !== "success") {
        setProblem(result.message ?? null);
        return;
      }
      const found = (result.data as Split[]).filter((s) => s.options.length > 0);
      setProblem(null);
      setSplits(found);
      take(found, (found.find((s) => s.id === saved.split?.id) ?? found[0])?.id ?? "");
    });
  };
  const choose = (next: How) => {
    setHow(next);
    if (next === "split" && !asked.current) find();
  };
  const split = splits?.find((s) => s.id === category);
  return (
    <FreshForm action={saveSplit}>
      <input type="hidden" name="orgSlug" value={orgSlug} />
      <input type="hidden" name="link" value={link} />
      <input type="hidden" name="seen" value={seen} />
      {how === "split" && split ? (
        <input
          type="hidden"
          name="split"
          value={JSON.stringify({
            id: split.id,
            name: split.name,
            options: split.options.map((o) => ({ ...o, location: at[o.id] || null })),
          })}
        />
      ) : null}
      <fieldset className="flex flex-col gap-2">
        <legend className="sr-only">{t("title")}</legend>
        {(
          [
            ["split", "byProperty"],
            ["one", "one"],
            ["whole", "whole"],
          ] as const
        ).map(([value, words]) => (
          <label
            key={value}
            className="border-input bg-surface has-checked:border-primary has-checked:bg-tint has-focus-visible:outline-ring flex min-h-12 cursor-pointer items-center gap-3 rounded-sm border-[1.5px] px-3 py-2 has-focus-visible:outline-2"
          >
            <input
              type="radio"
              name="how"
              value={value}
              checked={how === value}
              data-controlled={how === value}
              onChange={() => choose(value)}
              className="accent-primary size-5 shrink-0"
            />
            <span className="flex min-w-0 flex-col">
              <span className="font-semibold">{t(words)}</span>
              <span className="text-muted-foreground text-sm">{t(`${words}Hint`)}</span>
            </span>
          </label>
        ))}
      </fieldset>
      {how === "one" ? (
        <Field id={`one-${link}`} label={t("propertyLabel")}>
          <Select name="one" defaultValue={saved.all_at ?? places[0]?.id}>
            {places.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
              </option>
            ))}
          </Select>
        </Field>
      ) : null}
      {how === "split" ? (
        <div className="flex flex-col gap-4">
          <p role="status" className={finding ? "text-muted-foreground text-sm" : "sr-only"}>
            {finding ? t("finding") : ""}
          </p>
          {problem ? <Alert tone="warning">{problem}</Alert> : null}
          {splits?.length === 0 ? <Alert tone="warning">{t("none")}</Alert> : null}
          {!split && saved.split ? (
            <FactRows
              phoneFit
              facts={saved.split.options.map((o) => ({
                label: o.name,
                value: places.find((p) => p.id === o.location)?.name ?? t("rest"),
              }))}
            />
          ) : null}
          {!finding && !split ? (
            <Button type="button" variant="secondary" className="self-start" onClick={find}>
              {t(saved.split && !problem ? "changeParts" : "find")}
            </Button>
          ) : null}
          {splits && splits.length > 1 ? (
            <Field id={`category-${link}`} label={t("category")}>
              <Select value={category} onChange={(e) => take(splits, e.target.value)}>
                {splits.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name}
                  </option>
                ))}
              </Select>
            </Field>
          ) : null}
          {split ? (
            <>
              <p className="text-muted-foreground text-sm">
                {splits!.length === 1 ? `${t("category")}: ${split.name}. ` : ""}
                {t("restHint")}
              </p>
              {split.options.map((o, i) => (
                <Field
                  key={`${split.id} ${o.id}`}
                  id={`part-${link}-${i}`}
                  label={t("partOf", { name: o.name })}
                >
                  <Select
                    value={at[o.id] ?? ""}
                    onChange={(e) => setAt((old) => ({ ...old, [o.id]: e.target.value }))}
                  >
                    <option value="">{t("rest")}</option>
                    {places.map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.name}
                      </option>
                    ))}
                  </Select>
                </Field>
              ))}
            </>
          ) : null}
        </div>
      ) : null}
      {how !== "split" || split ? (
        <>
          <p className="text-muted-foreground text-sm">{t("again")}</p>
          <SubmitButton size="md" className="self-start">
            {t("save")}
          </SubmitButton>
        </>
      ) : null}
    </FreshForm>
  );
}
