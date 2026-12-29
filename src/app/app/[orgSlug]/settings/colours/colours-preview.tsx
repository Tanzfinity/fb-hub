"use client";

import { useTranslations } from "next-intl";
import { BoxBody } from "@/components/ui/open-row";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { TintBox } from "@/components/ui/tint-box";
import type { BusinessColours } from "@/core/business-colours/choice";
import { previewTokens } from "@/core/business-colours/sunrise";
import type { Mode } from "@/core/business-colours/theme";
import { cn } from "@/lib/utils";

const MODES: Mode[] = ["light", "dark"];
const CHECKS = [
  ["opening", "done", "bg-success-tint text-success"],
  ["fridge", "urgent", "bg-danger-tint text-danger"],
  ["figures", "missing", "bg-warning-tint text-warning"],
] as const;
/** Heights of the bars, in per cent. */
const BARS = [45, 70, 55, 90, 65];

/** A small picture of the app in the colours chosen, in light and in dark. A picture: nothing in it works. */
export function ColoursPreview({ choice, name }: { choice: BusinessColours | null; name: string }) {
  const t = useTranslations("settings.colours.preview");
  return (
    <TintBox
      heading="h2"
      title={t("title", { name })}
      description={t("description")}
      tone="mauve"
      aria-live="polite"
    >
      <BoxBody>
        <Tabs defaultValue="light" className="flex flex-col gap-4">
          <TabsList variant="underline" aria-label={t("tabs")}>
            {MODES.map((mode) => (
              <TabsTrigger key={mode} value={mode}>
                {t(mode)}
              </TabsTrigger>
            ))}
          </TabsList>
          {MODES.map((mode) => (
            <TabsContent key={mode} value={mode}>
              <Picture choice={choice} mode={mode} label={t("picture", { name, mode: t(mode) })} />
            </TabsContent>
          ))}
        </Tabs>
      </BoxBody>
    </TintBox>
  );
}

function Picture({
  choice,
  mode,
  label,
}: {
  choice: BusinessColours | null;
  mode: Mode;
  label: string;
}) {
  const t = useTranslations("settings.colours.preview");
  const vars = Object.fromEntries(
    Object.entries(previewTokens(choice, mode)).map(([key, value]) => [`--${key}`, value]),
  ) as React.CSSProperties;
  return (
    <div
      role="img"
      aria-label={label}
      style={vars}
      className="border-border bg-background text-foreground overflow-hidden rounded-(--radius-box) border"
    >
      <div className="flex flex-col gap-3 bg-(image:--home-band) p-4">
        <p className="text-xl font-bold">{t("greeting")}</p>
        <div className="grid grid-cols-2 gap-3">
          {(["onShift", "covers"] as const).map((key) => (
            <div key={key} className="border-border bg-surface rounded-(--radius-box) border p-3">
              <p className="text-xl font-bold tabular-nums">{t(`${key}Figure`)}</p>
              <p className="text-muted-foreground text-sm">{t(key)}</p>
            </div>
          ))}
        </div>
      </div>
      <div className="flex flex-col gap-4 p-4">
        <div className="border-border bg-surface overflow-hidden rounded-(--radius-box) border">
          <p className="bg-box-peach px-4 py-2.5 font-bold">{t("checks")}</p>
          {CHECKS.map(([key, status, tone]) => (
            <p
              key={key}
              className="border-border flex flex-wrap items-center justify-between gap-2 border-t px-4 py-2.5 text-[15px]"
            >
              {t(key)}
              <span className={cn("rounded-full px-2.5 py-0.5 text-sm font-bold", tone)}>
                {t(status)}
              </span>
            </p>
          ))}
        </div>
        <div className="border-border bg-surface overflow-hidden rounded-(--radius-box) border">
          <p className="bg-box-mauve px-4 py-2.5 font-bold">{t("sales")}</p>
          <div className="flex h-28 items-end gap-3 px-4 pt-3">
            {BARS.map((height) => (
              <span key={height} className="bg-chart-track flex h-full flex-1 items-end">
                <span className="bg-chart-line w-full" style={{ height: `${height}%` }} />
              </span>
            ))}
          </div>
          <p className="text-accent-text px-4 py-2.5 text-[15px] font-semibold underline underline-offset-4">
            {t("link")}
          </p>
        </div>
        <span className="glass-rim bg-cta text-cta-foreground self-start rounded-(--radius-button) px-5 py-2.5 font-bold">
          {t("button")}
        </span>
      </div>
    </div>
  );
}
