import { getTranslations } from "next-intl/server";
import { Alert } from "@/components/ui/feedback";
import Link from "@/components/ui/link";
import { FactRows, OpenRow } from "@/components/ui/open-row";
import { getWorkspace } from "@/core/tenancy";
import { formatDateTime } from "@/core/time";
import { loadSetup } from "../data";
import { isOld } from "../link-read";
import { loadWaiting } from "../link-figure-load";
import type { Links } from "../links";
import { ReadNow } from "./link-read-now";
import { SplitForm } from "./link-split-form";

/** On the card of a connected company: when its accounts were read, how they are split, and the way to the figures. */
export async function LinkSplit({
  orgSlug,
  company,
  links,
}: {
  orgSlug: string;
  company: Links["companies"][number];
  links: Links;
}) {
  if (!company.link) return null;
  const ws = await getWorkspace(orgSlug);
  const [waiting, setup, t] = await Promise.all([
    loadWaiting(ws),
    loadSetup(ws),
    getTranslations("finance.links.figures"),
  ]);
  const reading = waiting?.links.find((l) => l.link === company.link!.id);
  if (!reading) return null;
  const one = setup.companies.filter((c) => !c.archived).length === 1;
  const places = setup.locations
    .filter((l) => l.company_id === company.id || (one && l.company_id === null))
    .map(({ id, name }) => ({ id, name }));
  const name = (id: string | null) =>
    [...setup.locations, ...setup.closed_locations].find((l) => l.id === id)?.name ?? "";
  const now = reading.split
    ? reading.split.name
    : reading.all_at
      ? t("split.oneIs", { place: name(reading.all_at) || (reading.all_at_name ?? "") })
      : reading.all_at_name
        ? t("split.oneGone", { place: reading.all_at_name })
        : t("split.whole");
  const live = company.link.status === "connected" && links.off === null && !company.archived;
  const old = live && reading.read_at !== null && isOld(reading.read_at, new Date());
  return (
    <>
      <FactRows
        phoneFit
        facts={[
          {
            label: t("readFact"),
            value: reading.read_at
              ? [formatDateTime(reading.read_at), old && t("old")].filter(Boolean).join(". ")
              : t("notYet"),
            alert: old,
          },
        ]}
      />
      <div className="border-border border-t">
        {live && links.may_manage ? (
          <OpenRow
            // saved: the row closes, and the form starts again
            key={company.link.seen}
            phoneFit
            title={t("split.title")}
            meta={t("split.meta")}
            word={now}
            openLabel={t("split.change")}
          >
            <SplitForm
              orgSlug={orgSlug}
              link={company.link.id}
              seen={company.link.seen}
              places={places}
              saved={{ split: reading.split, all_at: reading.all_at }}
            />
          </OpenRow>
        ) : (
          <FactRows
            phoneFit
            className="border-t-0"
            facts={[{ label: t("split.title"), value: now }]}
          />
        )}
      </div>
      <div className="border-border flex flex-col gap-3 border-t px-5 py-4">
        {reading.blocked ? (
          <Alert tone="warning" live={false}>
            {reading.blocked}
          </Alert>
        ) : null}
        {reading.problem && live && !reading.reading ? (
          <Alert tone="warning" live={false}>
            {t(`problem.${reading.problem}`)}
          </Alert>
        ) : null}
        {live && !reading.read_at && !reading.problem && !reading.blocked && !reading.reading ? (
          <p className="text-sm">{t(places.length > 1 ? "split.firstSplit" : "split.firstRead")}</p>
        ) : null}
        <div className="flex flex-wrap items-center gap-x-5 gap-y-2">
          {live ? (
            <ReadNow
              orgSlug={orgSlug}
              link={company.link.id}
              name={company.name}
              reading={reading.reading}
            />
          ) : null}
          {reading.read_at ? (
            <Link
              href={`/app/${orgSlug}/finance/import`}
              className="text-accent-text inline-flex min-h-11 items-center font-semibold underline-offset-4 hover:underline"
            >
              {t("look")}
              <span className="sr-only">, {company.name}</span>
            </Link>
          ) : null}
        </div>
      </div>
    </>
  );
}
