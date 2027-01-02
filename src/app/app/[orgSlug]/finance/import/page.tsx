import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import { PageHeader } from "@/components/app-shell/page-header";
import { FinanceTabs } from "@/components/app-shell/section-tabs";
import { Button } from "@/components/ui/button";
import { Alert, EmptyState } from "@/components/ui/feedback";
import Link from "@/components/ui/link";
import { ListRow, ListRows } from "@/components/ui/list-row";
import { ActionRow, BoxBody, FactRows, OpenRow, OpenRows } from "@/components/ui/open-row";
import { ShowMoreRows } from "@/components/ui/show-more";
import { TintBox } from "@/components/ui/tint-box";
import { formatPence } from "@/core/money";
import { getCurrentProperty } from "@/core/properties";
import { can, getWorkspace, type Workspace } from "@/core/tenancy";
import { formatDateTime, londonToday } from "@/core/time";
import {
  RemoveAccounts,
  SavedMatches,
  SavedPeople,
} from "@/modules/finance/components/account-matches";
import { FootNote, MonthBar } from "@/modules/finance/components/month-bar";
import { UploadAccounts } from "@/modules/finance/components/upload-accounts";
import {
  loadImportAccounts,
  loadImports,
  loadMatchesSeen,
  loadSetup,
  type Import,
} from "@/modules/finance/data";
import { USE_FORM } from "@/modules/finance/components/use-form";
import { LinkMonth } from "@/modules/finance/components/link-month";
import { checkHref, LinkMonths } from "@/modules/finance/components/link-months";
import { mayDo } from "@/modules/finance/link-compare";
import { loadFromLink, loadWaiting } from "@/modules/finance/link-figure-load";
import { LEFT_OUT, matchOf, type MatchLine } from "@/modules/finance/import/match";
import { formatMonth, monthOf, monthOptions } from "@/modules/finance/months";
import { SetupSwitch } from "@/modules/finance/components/setup-switch";
import { financeGate } from "@/modules/finance/open";
import { WHOLE_BUSINESS } from "@/modules/finance/schemas";
import { accountLines, isTypedPay, locationsFor, type FinanceSetup } from "@/modules/finance/setup";
import type { Area } from "@/modules/finance/statement";

/** "Read now" waits for Xero for up to 90 seconds (link-figure-actions.ts): this is the limit of the actions of this page. */
export const maxDuration = 120;

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("finance.import");
  return { title: t("title") };
}

/**
 * Accounts from a spreadsheet: upload, what was uploaded, and the match of each account. Accounts hold wages, so only
 * someone who can see pay uploads or matches; the others are told that something is hidden.
 */
export default async function FinanceImportPage({
  params,
  searchParams,
}: PageProps<"/app/[orgSlug]/finance/import">) {
  const { orgSlug } = await params;
  const sp = await searchParams;
  const ws = await getWorkspace(orgSlug);
  const t = await getTranslations("finance.import");
  const tf = await getTranslations("finance");
  const base = `/app/${ws.organisation.slug}/finance/import`;
  const gate = await financeGate(ws, "finance.view", { title: t("title"), next: base });
  if (gate) return gate;

  const [setup, { current }] = await Promise.all([loadSetup(ws), getCurrentProperty(ws)]);
  const places = [
    ...locationsFor(setup, sp.property).map((l) => ({ value: l.id, label: l.name })),
    ...(setup.whole_business ? [{ value: WHOLE_BUSINESS, label: tf("wholeBusiness") }] : []),
  ];
  const place =
    places.find((p) => p.value === sp.property) ??
    places.find((p) => p.value === current?.id) ??
    places[0];
  const manage = can(ws, "finance.manage");
  // Each connected company, for who manages Finance for the whole business (loadWaiting).
  // Spreadsheets need nothing of it: when it does not load, the rest of the page is still there.
  const loaded = await loadWaiting(ws).catch(() => "failed" as const);
  const waiting = loaded === "failed" ? null : loaded;
  const link = waiting?.links.find((l) => l.link === sp.accounts);
  const read = link?.months?.find((m) => m.month === `${sp.month}-01`);
  if (link && read) {
    const words = formatMonth(read.month);
    const tl = await getTranslations("finance.links.figures");
    const months = link.months!.map((m) => m.month).sort();
    const may = mayDo(link, read);
    return (
      <div className="flex flex-col gap-6">
        <PageHeader
          title={tl("monthAgainst", { month: words })}
          description={tl("about", {
            company: link.company_name,
            read: read.read_at
              ? tl("readAt", { when: formatDateTime(read.read_at) })
              : tl("neverRead"),
          })}
          actions={
            <>
              <Button asChild variant="secondary" size="lg">
                <Link href={base}>{may === "use" ? tl("notNow") : tl("close")}</Link>
              </Button>
              {may === "use" ? (
                <Button type="submit" size="lg" form={USE_FORM}>
                  {tl("use")}
                </Button>
              ) : null}
            </>
          }
        />
        <FinanceTabs ws={ws} />
        <MonthBar
          month={read.month}
          last={months.at(-1)}
          href={(m) => checkHref(ws.organisation.slug, link.link, m)}
        />
        <LinkMonth
          key={read.month}
          {...{ ws, setup, link }}
          month={read}
          first={current?.id ?? null}
        />
        <FootNote />
      </div>
    );
  }
  const tl = await getTranslations("finance.links.figures");
  const connected = !!waiting?.links.length;
  const header = (
    <>
      <PageHeader
        title={connected ? tl("title") : t("title")}
        description={connected ? tl("description") : t("description")}
        actions={<SetupSwitch ws={ws} at="import" />}
      />
      <FinanceTabs ws={ws} />
    </>
  );
  if (!place)
    return (
      <div className="flex flex-col gap-6">
        {header}
        <EmptyState title={tf("noProperty")} />
      </div>
    );

  const location = place.value === WHOLE_BUSINESS ? null : place.value;
  const [imports, fromLink] = await Promise.all([
    loadImports(ws, location),
    loadFromLink(ws, null),
  ]);
  /** When the accounts of a record were read, where they came from the accounting software. */
  const readAt = new Map(fromLink?.map((p) => [p.import_id, p.read_at]));
  const mayMatch = manage && setup.sees_pay;
  const here = `${base}?property=${place.value}`;
  const open = imports.find((i) => i.id === sp.import);
  const today = londonToday();

  const usedWords = (i: Import) => {
    const when = formatDateTime(i.imported_at);
    if (i.source === "link")
      return i.imported_by ? tl("usedBy", { name: i.imported_by, when }) : tl("usedOn", { when });
    return i.imported_by
      ? t("uploadedBy", { name: i.imported_by, when })
      : t("uploadedOn", { when });
  };

  return (
    <div className="flex flex-col gap-6">
      {header}
      {loaded === "failed" ? (
        <Alert tone="warning" live={false}>
          {tl("linkNotLoaded")}
        </Alert>
      ) : null}
      {open
        ? null
        : waiting?.links.map((l) => (
            <LinkMonths key={l.link} ws={ws} link={l} hidden={waiting.hidden} />
          ))}
      <MonthBar href={() => here} properties={places} property={place.value} />
      {open ? (
        <ImportDetail
          ws={ws}
          setup={setup}
          location={location}
          record={open}
          readAt={readAt.get(open.id) ?? null}
          mayMatch={mayMatch}
          back={here}
        />
      ) : mayMatch ? (
        <UploadAccounts
          key={place.value}
          place={{ orgSlug: ws.organisation.slug, locationId: place.value, name: place.label }}
          months={monthOptions(today, 60, 0)}
          now={monthOf(today)}
          lines={accountLines(setup, location)}
        />
      ) : (
        <Alert tone="info" live={false}>
          {t(manage ? "noPay" : "noManage")}
        </Alert>
      )}
      {!setup.sees_pay && imports.length ? (
        <Alert tone="info" live={false}>
          {t("hidden")}
        </Alert>
      ) : null}
      {imports.length ? (
        <ListRows
          title={connected || readAt.size ? tl("listTitle") : t("listTitle")}
          count={place.label}
          tone="cream"
        >
          {imports.map((i) => (
            <ListRow
              key={i.id}
              href={`${here}&import=${i.id}`}
              title={formatMonth(i.month)}
              fullTitle
              meta={[
                readAt.has(i.id) && tl("listFrom", { when: formatDateTime(readAt.get(i.id)!) }),
                readAt.has(i.id) ? null : usedWords(i),
                i.status === "counts" && i.month_locked && t("locked"),
                i.status === "counts" && i.not_matched
                  ? t("openAccounts", { count: i.not_matched })
                  : null,
              ]
                .filter(Boolean)
                .join(", ")}
              status={{
                label: t(`status.${i.status as "counts"}`),
                tone: i.status === "counts" ? "success" : "neutral",
              }}
            />
          ))}
        </ListRows>
      ) : (
        <EmptyState title={t("none", { place: place.label })} />
      )}
      <FootNote />
    </div>
  );
}

async function ImportDetail({
  ws,
  setup,
  location,
  record,
  readAt,
  mayMatch,
  back,
}: {
  ws: Workspace;
  setup: FinanceSetup;
  location: string | null;
  record: Import;
  /** When what counts was read from the accounting software. */
  readAt: string | null;
  mayMatch: boolean;
  back: string;
}) {
  const t = await getTranslations("finance.import");
  const tf = await getTranslations("finance");
  const tl = await getTranslations("finance.links.figures");
  const tc = await getTranslations("common");
  const counts = record.status === "counts";
  const edit = mayMatch && counts;
  const [accounts, seen] = await Promise.all([
    loadImportAccounts(ws, record.id),
    edit ? loadMatchesSeen(ws, location) : "",
  ]);
  const hasWages = accounts.some((a) => a.line && isTypedPay(a.line));
  const profit = (pence: number) =>
    pence < 0 ? t("lossOf", { amount: formatPence(-pence) }) : formatPence(pence);
  const when = formatDateTime(record.imported_at);
  const matchFor = (a: (typeof accounts)[number]) =>
    a.line ? matchOf(a.line as MatchLine, (a.area ?? "shared") as Area) : null;
  return (
    <TintBox
      heading="h2"
      tone="peach"
      title={t("detailTitle", { month: formatMonth(record.month) })}
      count={t(`status.${record.status as "counts"}`)}
    >
      <FactRows
        phoneFit
        facts={[
          readAt ? { label: tl("readFact"), value: formatDateTime(readAt) } : null,
          record.file_name
            ? {
                label: record.source === "link" ? tl("organisation") : t("facts.file"),
                value: record.file_name,
              }
            : null,
          {
            label: record.source === "link" ? tl("usedFact") : t("facts.by"),
            value: record.imported_by ? t("byWhen", { name: record.imported_by, when }) : when,
          },
          record.total_pence !== null
            ? { label: t("facts.total"), value: profit(record.total_pence) }
            : null,
          record.own_pence !== null
            ? { label: t("facts.own"), value: profit(record.own_pence) }
            : null,
          setup.sees_pay && hasWages
            ? { label: t("people.fact"), value: record.people ?? tf("costs.noPeople") }
            : null,
          record.month_locked ? { label: t("facts.status"), value: t("locked") } : null,
        ]}
      />
      {edit ? (
        <>
          {record.month_locked ? (
            <BoxBody>
              <p>{t("lockedMatches")}</p>
            </BoxBody>
          ) : null}
          {hasWages && !record.month_locked ? (
            <SavedPeople
              key={`people-${seen}`}
              orgSlug={ws.organisation.slug}
              id={record.id}
              seen={seen}
              people={record.people}
            />
          ) : null}
          {/* A new form whenever what is saved has changed. */}
          <SavedMatches
            key={seen}
            orgSlug={ws.organisation.slug}
            locationId={location ?? WHOLE_BUSINESS}
            seen={seen}
            accounts={accounts.map((a) => ({
              key: a.account_key,
              code: a.code,
              name: a.name,
              pence: a.amount_pence,
            }))}
            saved={Object.fromEntries(accounts.map((a) => [a.account_key, matchFor(a)]))}
            lines={accountLines(setup, location)}
          />
          {record.month_locked ? null : (
            <OpenRows>
              <OpenRow phoneFit title={t("remove.title")}>
                <RemoveAccounts
                  orgSlug={ws.organisation.slug}
                  id={record.id}
                  month={record.month}
                  fromLink={readAt !== null}
                />
              </OpenRow>
            </OpenRows>
          )}
        </>
      ) : (
        <>
          {counts ? null : (
            <BoxBody>
              <p>{t("readOnlyOld")}</p>
            </BoxBody>
          )}
          {accounts.length ? (
            <ShowMoreRows as="ul" className="divide-border border-border divide-y border-t">
              {accounts.map((a) => {
                const m = matchFor(a);
                return (
                  <li key={a.account_key}>
                    <ActionRow
                      phoneFit
                      title={[a.code, a.name].filter(Boolean).join(" ")}
                      meta={
                        !m
                          ? t("match.notMatched")
                          : m.line === LEFT_OUT
                            ? t("match.leftOut")
                            : m.area === "shared"
                              ? tf(`lines.${m.line}`)
                              : `${tf(`lines.${m.line}`)}, ${tf(`areas.${m.area}`)}`
                      }
                      word={
                        a.amount_pence === 0
                          ? t("match.nothing")
                          : t(a.amount_pence < 0 ? "match.out" : "match.in", {
                              amount: formatPence(Math.abs(a.amount_pence)),
                            })
                      }
                    />
                  </li>
                );
              })}
            </ShowMoreRows>
          ) : (
            <BoxBody>
              <p>{t("noneVisible")}</p>
            </BoxBody>
          )}
        </>
      )}
      <BoxBody>
        <Button asChild variant="secondary" size="lg" className="self-start">
          <Link href={back}>{tc("closeRow")}</Link>
        </Button>
      </BoxBody>
    </TintBox>
  );
}
