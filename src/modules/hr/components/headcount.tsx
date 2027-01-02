import { useTranslations } from "next-intl";
import { ActionForm } from "@/components/forms/action-form";
import { SubmitButton } from "@/components/forms/submit-button";
import { EmptyState } from "@/components/ui/feedback";
import { Field, Input, Select } from "@/components/ui/form-controls";
import Link from "@/components/ui/link";
import { ActionRow, BoxBody, FactRows, OpenRow, OpenRows } from "@/components/ui/open-row";
import { TintBox } from "@/components/ui/tint-box";
import { formatPence } from "@/core/money";
import { formatDate } from "@/core/time";
import {
  gapOf,
  monthOn,
  spansOf,
  startsLater,
  type Headcount,
  type HeadcountRow,
} from "../headcount";
import { saveHeadcount } from "../plan-actions";

const WORDS = new Intl.DateTimeFormat("en-GB", { month: "long", year: "numeric", timeZone: "UTC" });
const monthWords = (m: string) => WORDS.format(new Date(`${m}T00:00:00Z`));
const pounds = (p: number) => formatPence(p).replace(/\.00$/, "");

/** From the first month of the year shown (a year back at most, also when an older year is open) to two years ahead. */
function months(plan: Headcount) {
  const now = `${plan.today.slice(0, 7)}-01`;
  const back = monthOn(now, -11);
  const first = plan.year > now ? now : plan.year < back ? back : plan.year;
  const list: string[] = [];
  for (let m = first; m <= monthOn(now, 24); m = monthOn(m, 1)) list.push(m);
  return { list, now };
}

function PlanFields({ plan, row }: { plan: Headcount; row?: HeadcountRow }) {
  const t = useTranslations("hr.plan.headcount");
  const id = row ? `${row.location_id}-${row.position_id}` : "new";
  const { list, now } = months(plan);
  const departments = plan.departments.filter(
    (d) => !row || !d.location_id || d.location_id === row.location_id,
  );
  return (
    <>
      <div className="grid gap-4 md:grid-cols-2">
        <Field id={`${id}-from`} label={t("from")}>
          <Select name="from" defaultValue={now.slice(0, 7)}>
            {list.map((m) => (
              <option key={m} value={m.slice(0, 7)}>
                {monthWords(m)}
              </option>
            ))}
          </Select>
        </Field>
        <Field id={`${id}-places`} label={t("places")} hint={t("placesHint")}>
          <Input
            name="places"
            inputMode="numeric"
            pattern="[0-9]{1,4}"
            maxLength={4}
            required
            defaultValue={row?.now ?? ""}
          />
        </Field>
        <Field id={`${id}-hours`} label={t("hours")}>
          <Input
            name="hours"
            inputMode="decimal"
            maxLength={4}
            required
            defaultValue={row?.hours_week ?? ""}
          />
        </Field>
        <Field id={`${id}-type`} label={t("payType")}>
          <Select name="payType" defaultValue={row?.pay_type ?? "hourly"}>
            <option value="hourly">{t("hourly")}</option>
            <option value="salary">{t("salary")}</option>
          </Select>
        </Field>
        {plan.finance ? (
          <Field id={`${id}-department`} label={t("department")} hint={t("departmentHint")}>
            <Select name="department" defaultValue={row?.department_id ?? ""}>
              <option value="">{t("shared")}</option>
              {departments.map((d) => (
                <option key={d.id} value={d.id}>
                  {d.name}
                </option>
              ))}
            </Select>
          </Field>
        ) : (
          <input type="hidden" name="department" value={row?.department_id ?? ""} />
        )}
      </div>
      <SubmitButton className="self-start max-md:w-full">{t("save")}</SubmitButton>
    </>
  );
}

function Position({ slug, plan, row }: { slug: string; plan: Headcount; row: HeadcountRow }) {
  const t = useTranslations("hr.plan.headcount");
  const gap = gapOf(row);
  const later = startsLater(row);
  const hidden = (
    <>
      <input type="hidden" name="orgSlug" value={slug} />
      <input type="hidden" name="place" value={row.location_id} />
      <input type="hidden" name="position" value={row.position_id} />
      <input type="hidden" name="seen" value={row.seen ?? ""} />
    </>
  );
  return (
    <OpenRow
      title={row.position}
      meta={[
        plan.places.length > 1 ? row.place : null,
        t("inPost", { n: row.in_post }),
        row.coming ? t("coming", { n: row.coming }) : null,
        row.open ? t("open", { n: row.open }) : null,
        gap?.kind === "short" ? t("short", { n: gap.n }) : null,
        gap?.kind === "over" ? t("over", { n: gap.n }) : null,
      ]
        .filter(Boolean)
        .join(" · ")}
      word={
        later
          ? t("fromMonth", { month: monthWords(later.from), n: later.places })
          : row.now === null
            ? t("noPlan")
            : t("planned", { n: row.now })
      }
      phoneFit
      flush
    >
      {row.seen ? (
        <FactRows
          className="border-t-0"
          facts={[
            ...spansOf(plan.year, row.planned).map((s) => ({
              label:
                s.from === s.to
                  ? monthWords(s.from)
                  : t("span", { from: monthWords(s.from), to: monthWords(s.to) }),
              value: s.plan ? t("spanPlan", s.plan) : t("noPlan"),
            })),
            row.cost_why === undefined
              ? null
              : {
                  label: t("cost"),
                  value: row.cost != null ? pounds(row.cost) : t(`why.${row.cost_why!}`),
                },
          ]}
        />
      ) : null}
      <div className="py-4 pr-5">
        <h3 className="mb-3 font-bold">{t(row.seen ? "change" : "planThis")}</h3>
        <ActionForm action={saveHeadcount} className="md:max-w-3xl">
          {hidden}
          <PlanFields plan={plan} row={row} />
        </ActionForm>
      </div>
      {row.changes.map((c) => (
        <ActionRow
          key={c.from}
          title={t("fromMonth", { month: monthWords(c.from), n: c.places })}
          phoneFit
        >
          <ActionForm action={saveHeadcount}>
            {hidden}
            <input type="hidden" name="from" value={c.from.slice(0, 7)} />
            <input type="hidden" name="remove" value="1" />
            <SubmitButton size="md" variant="secondary">
              <span>
                {t("remove")}
                <span className="sr-only">
                  , {row.position}, {monthWords(c.from)}
                </span>
              </span>
            </SubmitButton>
          </ActionForm>
        </ActionRow>
      ))}
    </OpenRow>
  );
}

export function HeadcountList({ slug, plan }: { slug: string; plan: Headcount }) {
  const t = useTranslations("hr.plan.headcount");
  if (!plan.rows.length)
    return <EmptyState title={t("empty")} body={plan.places.length ? undefined : t("noPlaces")} />;
  return (
    <TintBox
      heading="h2"
      tone="mauve"
      title={t("positions")}
      count={plan.rows.length}
      description={t("positionsHint")}
    >
      <OpenRows>
        {plan.rows.map((r) => (
          <Position key={`${r.location_id}${r.position_id}`} slug={slug} plan={plan} row={r} />
        ))}
      </OpenRows>
      {plan.no_position ? (
        <BoxBody className="text-muted-foreground text-sm">
          {t("noPosition", { n: plan.no_position })}
        </BoxBody>
      ) : null}
    </TintBox>
  );
}

export function PlanPosition({ slug, plan }: { slug: string; plan: Headcount }) {
  const t = useTranslations("hr.plan.headcount");
  return (
    <TintBox heading="h2" tone="peach" title={t("new")}>
      <OpenRows>
        <OpenRow title={t("newPosition")} meta={t("newHint")}>
          <ActionForm action={saveHeadcount} className="md:max-w-3xl">
            <input type="hidden" name="orgSlug" value={slug} />
            <div className="grid gap-4 md:grid-cols-2">
              <Field id="new-position" label={t("position")}>
                <Select name="position" required defaultValue="">
                  <option value="">{t("choosePosition")}</option>
                  {plan.positions.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.name}
                    </option>
                  ))}
                </Select>
              </Field>
              <Field id="new-place" label={t("place")}>
                <Select name="place" defaultValue={plan.places[0]!.id}>
                  {plan.places.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.name}
                    </option>
                  ))}
                </Select>
              </Field>
            </div>
            <PlanFields plan={plan} />
          </ActionForm>
        </OpenRow>
      </OpenRows>
    </TintBox>
  );
}

/** Only for whoever manages pay (the database leaves `cost` out for everybody else). */
export function HeadcountCost({ slug, plan }: { slug: string; plan: Headcount }) {
  const t = useTranslations("hr.plan.headcount");
  if (!plan.cost) return null;
  const { why, total, rates_until } = plan.cost;
  const link = "text-accent-text font-semibold underline underline-offset-4";
  return (
    <TintBox heading="h2" tone="cream" title={t("costTitle")}>
      <BoxBody>
        {total === null ? (
          <p>{t(`totalWhy.${why!}`)}</p>
        ) : (
          <p className="text-2xl font-bold tabular-nums">{pounds(total)}</p>
        )}
        <div className="text-muted-foreground flex max-w-3xl flex-col gap-1 text-sm">
          <p>{t("costNote")}</p>
          {rates_until ? <p>{t("ratesUntil", { date: formatDate(rates_until) })}</p> : null}
          {plan.finance && total !== null ? <p>{t("toBudget")}</p> : null}
        </div>
        {why === "no_band" ? (
          <Link href={`/app/${slug}/staff/pay/bands`} className={link}>
            {t("toBands")}
          </Link>
        ) : null}
      </BoxBody>
    </TintBox>
  );
}
