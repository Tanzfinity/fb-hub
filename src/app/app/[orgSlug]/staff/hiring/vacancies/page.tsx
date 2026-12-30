import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import { EmptyState } from "@/components/ui/feedback";
import { FactRows, OpenRow, OpenRows } from "@/components/ui/open-row";
import { TintBox } from "@/components/ui/tint-box";
import { listTeam } from "@/core/people";
import { formatDate } from "@/core/time";
import { OfferToApprove } from "@/modules/hr/hiring/components/offer-pay";
import {
  DecideForm,
  SwitchVacancy,
  VacancyForm,
} from "@/modules/hr/hiring/components/vacancy-forms";
import { getHiringWorkspace, HiringFrame, readHiring } from "@/modules/hr/hiring/frame";
import { payRange, type Vacancy } from "@/modules/hr/hiring/shared";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("hr.hiring");
  return { title: t("title") };
}

const GROUPS = [
  ["asked", "peach"],
  ["sent_back", "peach"],
  ["open", "mauve"],
  ["filled", "cream"],
  ["closed", "cream"],
] as const;

/** Vacancies: asked for, approved by somebody else, open, and what is over. */
export default async function VacanciesPage({
  params,
  searchParams,
}: PageProps<"/app/[orgSlug]/staff/hiring/vacancies">) {
  const [{ orgSlug }, sp] = await Promise.all([params, searchParams]);
  const ws = await getHiringWorkspace(orgSlug, "vacancies");
  const t = await getTranslations("hr.hiring");
  const [data, team] = await Promise.all([readHiring(ws), listTeam(ws)]);
  const v = data.vacancies;
  const slug = ws.organisation.slug;
  if (!v)
    return (
      <HiringFrame ws={ws} tab="vacancies" data={data}>
        {null}
      </HiringFrame>
    );
  const form = {
    orgSlug: slug,
    jobs: v.jobs,
    places: v.locations,
    people: team
      .filter((p) => p.inReach && p.membershipId)
      .map((p) => ({ id: p.membershipId!, name: p.name })),
    approval: v.approval,
  };
  const row = (x: Vacancy) => {
    const pay = payRange(x);
    return (
      <OpenRow
        key={x.id}
        title={x.job}
        meta={[
          x.department ? `${x.department}, ${x.location}` : x.location,
          t("vacancies.places", { count: x.places }),
          pay && x.pay_per ? t(`pay.${x.pay_per}`, { pay }) : null,
          x.state === "open" && x.on_page ? t("vacancies.isOnPage") : null,
          x.offers?.length ? t("offer.waitCount", { count: x.offers.length }) : null,
        ]
          .filter(Boolean)
          .join(" · ")}
        word={
          x.state === "open" || x.state === "filled"
            ? t("vacancies.count", { hired: x.hired, places: x.places })
            : undefined
        }
        open={(x.state === "asked" && x.can_decide) || !!x.offers?.some((o) => o.can_decide)}
        phoneFit
      >
        <div className="flex flex-col gap-5">
          {x.offers?.map((o) => (
            <OfferToApprove key={o.id} orgSlug={slug} offer={o} />
          ))}
          <FactRows
            className="border-t-0"
            phoneFit
            facts={[
              { label: t("vacancies.askedBy"), value: x.asked_by ?? t("vacancies.nobody") },
              {
                label: t("vacancies.why"),
                value:
                  x.why === "replaces"
                    ? x.replaces
                      ? t("vacancies.replacesName", { name: x.replaces })
                      : t("vacancies.whys.replaces")
                    : t("vacancies.whys.new"),
              },
              x.hours ? { label: t("vacancies.hours"), value: x.hours } : null,
              x.note ? { label: t("vacancies.note"), value: x.note } : null,
              x.decision_note ? { label: t("vacancies.answer"), value: x.decision_note } : null,
              x.decided_by && x.decided_at && x.state !== "sent_back"
                ? {
                    label: t("vacancies.approvedLabel"),
                    value: `${x.decided_by}, ${formatDate(x.decided_at)}`,
                  }
                : null,
              x.opened_on
                ? { label: t("vacancies.openedOn"), value: formatDate(x.opened_on) }
                : null,
              x.ended_on ? { label: t("vacancies.endedOn"), value: formatDate(x.ended_on) } : null,
            ]}
          />
          {x.state === "asked" && x.can_decide ? <DecideForm orgSlug={slug} vacancy={x} /> : null}
          {x.state === "asked" && !x.can_decide ? (
            <p className="text-muted-foreground text-sm">
              {t(x.mine ? "vacancies.mineWaits" : "vacancies.waits")}
            </p>
          ) : null}
          {x.can_edit && x.state === "open" ? <SwitchVacancy orgSlug={slug} vacancy={x} /> : null}
          {x.can_edit ? (
            <details>
              <summary className="text-accent-text flex min-h-11 cursor-pointer items-center font-bold">
                {t(
                  x.state === "closed" || x.state === "filled"
                    ? "vacancies.reopen"
                    : "vacancies.change",
                )}
                <span className="sr-only">, {x.job}</span>
              </summary>
              <div className="pt-3">
                <VacancyForm {...form} vacancy={x} />
              </div>
            </details>
          ) : null}
        </div>
      </OpenRow>
    );
  };
  return (
    <HiringFrame ws={ws} tab="vacancies" data={data}>
      {v.can_hire ? (
        <TintBox
          heading="h2"
          tone="cream"
          title={t("vacancies.ask")}
          id="ask"
          className="scroll-mt-24"
        >
          <OpenRows>
            <OpenRow
              title={t("vacancies.new")}
              meta={t(v.approval ? "vacancies.askHint" : "vacancies.askHintOff")}
              open={sp.ask === "1"}
            >
              <VacancyForm {...form} />
            </OpenRow>
          </OpenRows>
        </TintBox>
      ) : null}
      {v.vacancies.length ? null : (
        <EmptyState title={t("vacancies.none")} body={t("vacancies.noneHint")} />
      )}
      {GROUPS.map(([state, tone]) => {
        const list = v.vacancies.filter((x) => x.state === state);
        return list.length ? (
          <TintBox
            key={state}
            heading="h2"
            tone={tone}
            title={t(`vacancies.states.${state}`)}
            count={list.length}
          >
            <OpenRows>{list.map(row)}</OpenRows>
          </TintBox>
        ) : null;
      })}
    </HiringFrame>
  );
}
