"use client";

import { useTranslations } from "next-intl";
import { useRef, useState } from "react";
import { Check, Copy } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Field, Textarea } from "@/components/ui/form-controls";

/** A code to paste somewhere else. If copying is not allowed, the text is selected instead. */
export function CopyText({
  id,
  label,
  hint,
  value,
}: {
  id: string;
  label: string;
  hint: string;
  value: string;
}) {
  const t = useTranslations("spa.online");
  const box = useRef<HTMLDivElement>(null);
  const [copied, setCopied] = useState(false);
  return (
    <div ref={box} className="flex flex-col gap-2">
      <Field id={id} label={label} hint={hint}>
        <Textarea
          readOnly
          rows={value.includes("\n") ? 3 : 2}
          value={value}
          className="font-mono text-sm break-all"
        />
      </Field>
      <Button
        type="button"
        variant="secondary"
        size="sm"
        className="self-start"
        aria-label={t("copyNamed", { name: label })}
        onClick={async () => {
          try {
            await navigator.clipboard.writeText(value);
            setCopied(true);
          } catch {
            box.current?.querySelector("textarea")?.select();
          }
        }}
      >
        {copied ? <Check aria-hidden /> : <Copy aria-hidden />}
        {t(copied ? "copied" : "copy")}
      </Button>
      <p role="status" className="sr-only">
        {copied ? t("copied") : ""}
      </p>
    </div>
  );
}
