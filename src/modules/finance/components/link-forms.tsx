"use client";

import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { ActionForm } from "@/components/forms/action-form";
import { SubmitButton } from "@/components/forms/submit-button";
import { Button } from "@/components/ui/button";
import type { ActionResult } from "@/core/action-result";
import { checkLink, chooseLink, endLink, startLink, switchLinks } from "../link-actions";
import type { Found } from "../links";

/** Goes to the sign-in page in the same tab. */
export function ConnectButton({
  orgSlug,
  company,
  name,
  how,
}: {
  orgSlug: string;
  company: string;
  name: string;
  /** again: it has stopped working. renew: it works, and somebody signs in anew, for example for a colleague who left. */
  how: "first" | "again" | "renew";
}) {
  const t = useTranslations("finance.links");
  return (
    <ActionForm
      action={async (prev: ActionResult, fd: FormData) => {
        const result = await startLink(prev, fd);
        const url = (result.data as { url?: string } | undefined)?.url;
        if (result.status === "success" && url) window.location.assign(url);
        return result;
      }}
      hideSuccess
    >
      <input type="hidden" name="orgSlug" value={orgSlug} />
      <input type="hidden" name="company" value={company} />
      <SubmitButton
        size="md"
        variant={how === "renew" ? "secondary" : undefined}
        className="self-start"
      >
        {t(how === "first" ? "connect" : "signInAgain")}
        <span className="sr-only">, {name}</span>
      </SubmitButton>
    </ActionForm>
  );
}

export function CheckButton({
  orgSlug,
  link,
  name,
}: {
  orgSlug: string;
  link: string;
  name: string;
}) {
  const t = useTranslations("finance.links");
  return (
    <ActionForm action={checkLink}>
      <input type="hidden" name="orgSlug" value={orgSlug} />
      <input type="hidden" name="link" value={link} />
      <SubmitButton size="md" variant="secondary" className="self-start">
        {t("checkNow")}
        <span className="sr-only">, {name}</span>
      </SubmitButton>
    </ActionForm>
  );
}

/** Asked once more in the page, because signing in again is the only way back. */
export function DisconnectButton({
  orgSlug,
  link,
  name,
  external,
}: {
  orgSlug: string;
  link: string;
  name: string;
  external: string;
}) {
  const t = useTranslations("finance.links");
  const [asking, setAsking] = useState(false);
  const keep = useRef<HTMLSpanElement>(null);
  const ask = useRef<HTMLSpanElement>(null);
  const asked = useRef(false);
  useEffect(() => {
    if (asking) keep.current?.querySelector("button")?.focus();
    else if (asked.current) ask.current?.querySelector("button")?.focus();
    asked.current = asking;
  }, [asking]);
  if (!asking)
    return (
      <span ref={ask} className="contents">
        <Button type="button" variant="secondary" onClick={() => setAsking(true)}>
          {t("disconnect")}
          <span className="sr-only">, {name}</span>
        </Button>
      </span>
    );
  return (
    <ActionForm action={endLink} className="w-full">
      <input type="hidden" name="orgSlug" value={orgSlug} />
      <input type="hidden" name="link" value={link} />
      <p>{t("disconnectAsk", { company: name, organisation: external })}</p>
      <div className="flex flex-wrap gap-2">
        <SubmitButton size="md" variant="destructive">
          {t("disconnectYes")}
        </SubmitButton>
        <span ref={keep} className="contents">
          <Button type="button" variant="ghost" onClick={() => setAsking(false)}>
            {t("disconnectNo")}
          </Button>
        </span>
      </div>
    </ActionForm>
  );
}

export function SwitchButton({ orgSlug, on }: { orgSlug: string; on: boolean }) {
  const t = useTranslations("finance.links");
  return (
    <ActionForm action={switchLinks}>
      <input type="hidden" name="orgSlug" value={orgSlug} />
      <input type="hidden" name="on" value={on ? "no" : "yes"} />
      <SubmitButton size="md" variant="secondary" className="self-start">
        {on ? t("switchOff") : t("switchOn")}
      </SubmitButton>
    </ActionForm>
  );
}

/** Always asked, also with one organisation: the wrong one would bring another company's figures. */
export function ChooseForm({
  orgSlug,
  start,
  found,
  cancelHref,
}: {
  orgSlug: string;
  start: string;
  found: Found;
  cancelHref: string;
}) {
  const t = useTranslations("finance.links");
  const router = useRouter();
  return (
    <ActionForm
      action={async (prev, fd) => {
        const result = await chooseLink(prev, fd);
        // the address still names the sign-in, which is used up
        if (result.status === "success") router.replace(cancelHref);
        return result;
      }}
      className="px-5 pt-4 pb-5"
    >
      <input type="hidden" name="orgSlug" value={orgSlug} />
      <input type="hidden" name="start" value={start} />
      <fieldset className="flex flex-col gap-2">
        <legend className="mb-2 font-semibold">
          {t("chooseWhich", { company: found.company })}
        </legend>
        {found.organisations.map((o) => {
          const pounds = o.currency === "GBP";
          return (
            <label
              key={o.id}
              className="border-input bg-surface has-checked:border-primary has-checked:bg-tint has-focus-visible:outline-ring flex min-h-12 cursor-pointer items-center gap-3 rounded-sm border-[1.5px] px-3 py-2 has-focus-visible:outline-2 has-disabled:cursor-not-allowed"
            >
              <input
                type="radio"
                name="organisation"
                value={o.id}
                disabled={!pounds}
                required
                className="accent-primary size-5 shrink-0"
              />
              <span className="flex min-w-0 flex-col">
                <span className="font-semibold break-words">{o.name}</span>
                {pounds ? null : (
                  <span className="text-muted-foreground text-sm">
                    {t("notPounds", { currency: o.currency ?? "?" })}
                  </span>
                )}
              </span>
            </label>
          );
        })}
      </fieldset>
      <div className="flex flex-wrap gap-2">
        {found.organisations.some((o) => o.currency === "GBP") ? (
          <SubmitButton size="md">{t("chooseYes")}</SubmitButton>
        ) : null}
        <Button asChild variant="ghost">
          <a href={cancelHref}>{t("chooseNo")}</a>
        </Button>
      </div>
      {found.provider === "xero" ? (
        <p className="text-muted-foreground text-sm">{t("chooseNoHint")}</p>
      ) : null}
    </ActionForm>
  );
}
