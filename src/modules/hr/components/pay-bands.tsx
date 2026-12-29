import { useTranslations } from "next-intl";
import Link from "@/components/ui/link";
import { ActionForm } from "@/components/forms/action-form";
import { SubmitButton } from "@/components/forms/submit-button";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/data-table";
import { EmptyState } from "@/components/ui/feedback";
import { Field, Input, Select } from "@/components/ui/form-controls";
import { ListRow, ListRows } from "@/components/ui/list-row";
import { ActionRow, BoxBody, OpenRow, OpenRows } from "@/components/ui/open-row";
import { TableScroll } from "@/components/ui/table-scroll";
import { TintBox } from "@/components/ui/tint-box";
import { formatPence } from "@/core/money";
import { formatDate } from "@/core/time";
import { removeBand, saveBand, saveMarket } from "../pay-request-actions";
import { ratePhrase } from "./pay-request-row";

type PayType = "hourly" | "salary";
export type PayBandsData = {
  can_edit_all: boolean;
  groups: {
    position_id: string;
    position: string;
    pay_type: PayType;
    people: number;
    /** Null for fewer than 5 people: the database never sends the figure. */
    middle_pence: number | null;
    market: { pence: number; source: string; seen_on: string } | null;
    bands: {
      id: string;
      location_id: string | null;
      location: string | null;
      min_pence: number;
      max_pence: number;
      from: string;
    }[];
  }[];
  with_band: number;
  below: { membership_id: string; name: string; position: string }[];
  positions: { id: string; name: string }[];
};

/** What each position is paid, from and to, beside what is paid here and what is paid elsewhere. */
export function PayBands({
  data,
  base,
  orgSlug,
  places,
  today,
}: {
  data: PayBandsData;
  base: string;
  orgSlug: string;
  places: { id: string; name: string }[];
  today: string;
}) {
  const t = useTranslations("hr.payBands");
  const tc = useTranslations("common");
  const range = (b: { min_pence: number; max_pence: number }, type: PayType) =>
    ratePhrase(t, b.max_pence, type).replace(
      formatPence(b.max_pence),
      `${formatPence(b.min_pence)} – ${formatPence(b.max_pence)}`,
    );
  // Positions with a band first; the rest keep their order.
  const groups = [...data.groups].sort((a, b) => Number(!a.bands.length) - Number(!b.bands.length));
  const all = data.groups.flatMap((g) => g.bands.map((b) => ({ ...b, g })));
  const typeSelect = (
    <Select name="payType" defaultValue="hourly">
      <option value="hourly">{t("hourly")}</option>
      <option value="salary">{t("salary")}</option>
    </Select>
  );
  const positionSelect = (
    <Select name="position" required defaultValue="">
      <option value="">{t("choosePosition")}</option>
      {data.positions.map((p) => (
        <option key={p.id} value={p.id}>
          {p.name}
        </option>
      ))}
    </Select>
  );
  return (
    <>
      <TintBox
        heading="h2"
        tone="peach"
        title={t("bandsTitle")}
        count={data.groups.length}
        description={`${t("bandsHint")} ${t("hiddenHint")}`}
      >
        {data.groups.length ? (
          <div className="border-border border-t">
            <TableScroll label={t("bandsTitle")}>
              <Table>
                <TableHeader>
                  <tr>
                    <TableHead>{t("position")}</TableHead>
                    <TableHead>{t("bandCol")}</TableHead>
                    <TableHead>{t("peopleCol")}</TableHead>
                    <TableHead>{t("middle")}</TableHead>
                    <TableHead>{t("market")}</TableHead>
                  </tr>
                </TableHeader>
                <TableBody>
                  {groups.map((g) => {
                    // The band in force is the newest that has started, for each place.
                    const now = g.bands.filter(
                      (b) =>
                        b.from <= today &&
                        !g.bands.some(
                          (x) =>
                            x.location_id === b.location_id && x.from > b.from && x.from <= today,
                        ),
                    );
                    return (
                      <TableRow key={`${g.position_id}-${g.pay_type}`}>
                        <TableCell className="font-medium">{g.position}</TableCell>
                        <TableCell>
                          {now.length
                            ? now.map((b) => (
                                <span key={b.id} className="block whitespace-nowrap">
                                  {b.location
                                    ? t("at", { band: range(b, g.pay_type), place: b.location })
                                    : range(b, g.pay_type)}
                                </span>
                              ))
                            : t("noBand")}
                        </TableCell>
                        <TableCell>{g.people}</TableCell>
                        <TableCell className="whitespace-nowrap">
                          {g.middle_pence === null
                            ? t("hidden")
                            : ratePhrase(t, g.middle_pence, g.pay_type)}
                        </TableCell>
                        <TableCell>
                          {g.market ? (
                            <>
                              <span className="block whitespace-nowrap">
                                {ratePhrase(t, g.market.pence, g.pay_type)}
                              </span>
                              <span className="text-muted-foreground text-sm">
                                {t("marketFrom", {
                                  source: g.market.source,
                                  date: formatDate(g.market.seen_on),
                                })}
                              </span>
                            </>
                          ) : (
                            t("notAdded")
                          )}
                        </TableCell>
                      </TableRow>
                    );
                  })}
                </TableBody>
              </Table>
            </TableScroll>
          </div>
        ) : (
          <EmptyState title={t("noGroups")} />
        )}
      </TintBox>
      <div id="below" className="scroll-mt-24">
        <ListRows title={t("belowTitle")} count={data.below.length} tone="mauve">
          {data.below.length ? (
            data.below.map((p) => (
              <ListRow
                key={p.membership_id}
                href={`${base}/staff/${p.membership_id}?tab=pay`}
                title={p.name}
                meta={p.position}
                word={tc("openRow")}
                fullTitle
              />
            ))
          ) : (
            <EmptyState title={t("belowNone")} />
          )}
        </ListRows>
      </div>
      <TintBox heading="h2" tone="cream" title={t("changeBands")}>
        <OpenRows>
          <OpenRow id="band" title={t("changeBand")} phoneFit>
            <ActionForm action={saveBand} className="md:max-w-3xl">
              <input type="hidden" name="orgSlug" value={orgSlug} />
              <div className="grid gap-4 md:grid-cols-2">
                <Field id="band-position" label={t("position")}>
                  {positionSelect}
                </Field>
                <Field id="band-place" label={t("where")}>
                  <Select name="location" defaultValue="" required={!data.can_edit_all}>
                    <option value="">
                      {data.can_edit_all ? t("everywhere") : t("choosePlace")}
                    </option>
                    {places.map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.name}
                      </option>
                    ))}
                  </Select>
                </Field>
                <Field id="band-type" label={t("payType")}>
                  {typeSelect}
                </Field>
                <Field id="band-from" label={t("starting")}>
                  <Input type="date" name="from" required defaultValue={today} />
                </Field>
                <Field id="band-min" label={t("min")}>
                  <Input name="min" inputMode="decimal" required maxLength={15} />
                </Field>
                <Field id="band-max" label={t("max")}>
                  <Input name="max" inputMode="decimal" required maxLength={15} />
                </Field>
              </div>
              <SubmitButton className="self-start max-md:w-full">{t("saveBand")}</SubmitButton>
            </ActionForm>
          </OpenRow>
          {data.can_edit_all ? (
            <OpenRow title={t("changeMarket")} phoneFit>
              <ActionForm action={saveMarket} className="md:max-w-3xl">
                <input type="hidden" name="orgSlug" value={orgSlug} />
                <div className="grid gap-4 md:grid-cols-2">
                  <Field id="market-position" label={t("position")}>
                    {positionSelect}
                  </Field>
                  <Field id="market-type" label={t("payType")}>
                    {typeSelect}
                  </Field>
                  <Field id="market-amount" label={t("marketAmount")} hint={t("marketAmountHint")}>
                    <Input name="amount" inputMode="decimal" maxLength={15} />
                  </Field>
                  <Field id="market-source" label={t("source")} hint={t("sourceHint")}>
                    <Input name="source" maxLength={200} />
                  </Field>
                  <Field id="market-seen" label={t("seenOn")}>
                    <Input type="date" name="seenOn" max={today} />
                  </Field>
                </div>
                <SubmitButton className="self-start max-md:w-full">{t("saveMarket")}</SubmitButton>
              </ActionForm>
            </OpenRow>
          ) : null}
          {all.length ? (
            <OpenRow title={t("bandsNow")} word={all.length} flush phoneFit>
              {all.map((b) => (
                <ActionRow
                  key={b.id}
                  phoneFit
                  title={`${b.g.position}, ${b.location ?? t("everywhere")}`}
                  meta={`${range(b, b.g.pay_type)}, ${t("fromDay", { date: formatDate(b.from) })}`}
                >
                  {data.can_edit_all || b.location_id ? (
                    <ActionForm action={removeBand}>
                      <input type="hidden" name="orgSlug" value={orgSlug} />
                      <input type="hidden" name="id" value={b.id} />
                      <SubmitButton size="md" variant="secondary">
                        <span>
                          {t("removeBand")}
                          <span className="sr-only">
                            , {b.g.position}, {formatDate(b.from)}
                          </span>
                        </span>
                      </SubmitButton>
                    </ActionForm>
                  ) : null}
                </ActionRow>
              ))}
            </OpenRow>
          ) : null}
        </OpenRows>
      </TintBox>
    </>
  );
}

/** Tips to pay first, beside the bonuses: one box, and the way to the page. */
export function TipsBox({ base, line }: { base: string; line: string | null }) {
  const t = useTranslations("hr.payBands");
  return (
    <TintBox heading="h2" tone="cream" title={t("tipsBox")} description={t("tipsBoxHint")}>
      <BoxBody className="flex-row flex-wrap items-center justify-between">
        <p className="font-semibold">{line ?? t("stats.tipsNoneNote")}</p>
        <Link
          href={`${base}/staff/tips`}
          className="text-accent-text inline-flex min-h-11 items-center font-semibold hover:underline"
        >
          {t("openTips")}
        </Link>
      </BoxBody>
    </TintBox>
  );
}
