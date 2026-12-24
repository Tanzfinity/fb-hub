import { getTranslations } from "next-intl/server";
import { Check } from "lucide-react";

const CARD =
  "bg-surface text-foreground absolute rounded-2xl shadow-[0_30px_60px_-24px_rgb(0_0_0/0.6),0_2px_6px_rgb(0_0_0/0.15)]";

/**
 * The sign-in pages' brand panel (owner-approved board, 09/12/2026: "modern corporate").
 * Sunrise's dark plum, faint flowing lines, the promise, a small arrangement of app cards marked as an
 * example, and three facts that are true of the service (database in London, two-step
 * sign-in, access by role). Decorative apart from the heading, so the cards are hidden from
 * assistive technology. No stock photos.
 */
export async function BrandPanel() {
  const t = await getTranslations("auth.panel");
  const facts = [t("factLondon"), t("factTwoStep"), t("factRoles")];
  return (
    <div className="bg-panel text-panel-foreground relative flex h-full flex-col overflow-hidden rounded-3xl p-12 [--ring:var(--accent)] xl:p-16">
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 bg-(image:--panel-lines) bg-cover bg-center opacity-55"
      />
      <div
        aria-hidden="true"
        className="pointer-events-none absolute -top-32 -right-32 size-[32rem] rounded-full bg-[radial-gradient(circle,var(--panel-glow),transparent_70%)]"
      />

      <div className="relative max-w-xl">
        <p className="text-accent text-[13px] font-bold tracking-[0.08em] uppercase">
          {t("eyebrow")}
        </p>
        <h2 className="mt-3.5 text-4xl leading-[1.08] font-extrabold tracking-[-0.025em] xl:text-[44px]">
          {t("title")}
        </h2>
        <p className="text-panel-foreground/80 mt-4 text-[17px] leading-relaxed">{t("body")}</p>
      </div>

      <div aria-hidden="true" className="relative my-auto h-[330px] w-full max-w-[600px] py-6">
        <div className={`${CARD} top-8 left-0 w-[350px] p-5`}>
          <div className="flex items-center justify-between gap-2">
            <b className="text-[15px]">{t("today")}</b>
            <span className="bg-tint text-accent-text rounded-full px-2.5 py-1 text-xs font-bold">
              {t("example")}
            </span>
          </div>
          <div className="mt-4 grid grid-cols-3 gap-3">
            <div>
              <div className="text-muted-foreground text-xs font-semibold">{t("checks")}</div>
              <div className="text-2xl font-extrabold tracking-tight">
                42<span className="text-muted-foreground text-sm">/45</span>
              </div>
              <div className="bg-surface-muted mt-2 h-1.5 rounded-full">
                <div className="bg-accent h-full w-[93%] rounded-full" />
              </div>
            </div>
            <div>
              <div className="text-muted-foreground text-xs font-semibold">{t("onShift")}</div>
              <div className="text-2xl font-extrabold tracking-tight">12</div>
              <div className="text-muted-foreground mt-1 text-xs">{t("departments")}</div>
            </div>
            <div>
              <div className="text-muted-foreground text-xs font-semibold">{t("issues")}</div>
              <div className="text-danger text-2xl font-extrabold tracking-tight">3</div>
              <div className="text-muted-foreground mt-1 text-xs">{t("overdue")}</div>
            </div>
          </div>
          <div className="border-border mt-4 flex flex-col gap-2.5 border-t pt-3 text-[13px]">
            <div className="flex justify-between gap-2">
              <span>{t("row1")}</span>
              <b className="text-accent-text">{t("row1Status")}</b>
            </div>
            <div className="flex justify-between gap-2">
              <span>{t("row2")}</span>
              <b className="text-accent-text">{t("row2Status")}</b>
            </div>
            <div className="flex justify-between gap-2">
              <span>{t("row3")}</span>
              <b className="text-danger">{t("row3Status")}</b>
            </div>
          </div>
        </div>

        <div className={`${CARD} top-0 right-0 w-[230px] p-4`}>
          <div className="text-muted-foreground text-xs font-semibold">{t("fridge")}</div>
          <div className="mt-1 flex items-baseline gap-2">
            <span className="text-2xl font-extrabold tracking-tight">3.2 °C</span>
            <span className="text-muted-foreground text-xs">{t("fridgeTime")}</span>
          </div>
          <div className="text-accent-text mt-2 flex items-center gap-1.5 text-[13px] font-bold">
            <Check className="size-3.5" strokeWidth={3} />
            {t("withinLimits")}
          </div>
        </div>

        <div className={`${CARD} top-[170px] right-0 w-[230px] p-4`}>
          <div className="text-muted-foreground text-xs font-semibold">{t("approvals")}</div>
          <b className="mt-1 block text-[15px]">{t("leave")}</b>
          <div className="text-muted-foreground text-[13px]">{t("leaveDates")}</div>
          <div className="mt-3 flex gap-2 text-[13px]">
            <span className="bg-ink text-ink-foreground flex-1 rounded-lg py-2 text-center font-bold">
              {t("approve")}
            </span>
            <span className="border-border flex-1 rounded-lg border py-2 text-center font-semibold">
              {t("decline")}
            </span>
          </div>
        </div>
      </div>

      <ul className="relative flex flex-wrap gap-x-7 gap-y-3">
        {facts.map((fact) => (
          <li key={fact} className="text-panel-foreground/90 flex items-center gap-2.5 text-sm">
            <span
              aria-hidden="true"
              className="bg-accent/15 text-accent grid size-7 place-items-center rounded-lg"
            >
              <Check className="size-3.5" strokeWidth={3} />
            </span>
            {fact}
          </li>
        ))}
      </ul>
    </div>
  );
}
