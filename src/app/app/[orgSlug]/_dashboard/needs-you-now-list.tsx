"use client";

import * as React from "react";
import Link from "@/components/ui/link";
import { ChevronRight, ListChecks, Plus } from "lucide-react";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { SearchField } from "@/components/ui/search-field";
import { Select } from "@/components/ui/form-controls";
import { Button } from "@/components/ui/button";
import { Badge, EmptyState } from "@/components/ui/feedback";
import {
  ItemCell,
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/data-table";
import { actionIcon } from "@/components/action-centre/action-icons";
import { ACTION_AREAS, type ActionArea } from "@/core/action-centre";

/** One Action Centre item, already worded on the server (plain data only). */
export type NeedsRow = {
  id: string;
  href: string;
  /** The item kind; the icon is looked up here. */
  icon: string;
  tone: "danger" | "warning" | "accent";
  title: string;
  subtitle: string;
  property: string;
  area: ActionArea;
  areaLabel: string;
  due: string | null;
  dueLabel: string;
  overdue: boolean;
  owner: string;
  severity: 1 | 2 | 3;
  severityLabel: string;
};

export type NeedsLabels = {
  title: string;
  /** "(7 open, 3 urgent)". */
  counts: string;
  status: string;
  open: string;
  snoozed: string;
  areas: string;
  all: string;
  areaNames: Record<ActionArea, string>;
  search: string;
  sort: string;
  mostUrgent: string;
  dueSoonest: string;
  newTask: string;
  item: string;
  property: string;
  area: string;
  due: string;
  owner: string;
  priority: string;
  action: string;
  /** "Open {title}" with the title already in place, per row id. */
  openItem: Record<string, string>;
  overdue: string;
  seeAll: string;
  empty: string;
  emptyHint: string;
  snoozedEmpty: string;
  noMatch: string;
};

/** Critical is a solid red pill (as on the mock-up); the word is always there too. */
const PRIORITY_TONE = { 1: "critical", 2: "warning", 3: "neutral" } as const;
/** Borderless rows: the cells drop the table's lines, hover still tints the row. */
const CELL = "border-b-0";

type Status = "open" | "snoozed";
type AreaFilter = "all" | ActionArea;

/**
 * The overview's working list: open and snoozed items with area tabs, search and sort. A
 * table from 768 px, stacked rows below. Shows the first rows; the Action Centre has the rest.
 */
export function NeedsYouNowList({
  open,
  snoozed,
  counts,
  labels,
  newTaskHref,
  seeAllHref,
  limit = 8,
}: {
  open: NeedsRow[];
  snoozed: NeedsRow[];
  counts: {
    open: number;
    snoozed: number;
    byArea: Record<Status, Record<ActionArea, number>>;
  };
  labels: NeedsLabels;
  newTaskHref: string | null;
  seeAllHref: string;
  limit?: number;
}) {
  const [status, setStatus] = React.useState<Status>("open");
  const [area, setArea] = React.useState<AreaFilter>("all");
  const [query, setQuery] = React.useState("");
  const [sort, setSort] = React.useState<"urgent" | "due">("urgent");
  const searchId = React.useId();
  const sortId = React.useId();

  const source = status === "open" ? open : snoozed;
  const q = query.trim().toLocaleLowerCase("en-GB");
  const shown = source
    .filter((r) => area === "all" || r.area === area)
    .filter(
      (r) =>
        !q ||
        [r.title, r.subtitle, r.property, r.owner].some((v) =>
          v.toLocaleLowerCase("en-GB").includes(q),
        ),
    );
  if (sort === "due") shown.sort((a, b) => (a.due ?? "￿").localeCompare(b.due ?? "￿"));
  const rows = shown.slice(0, limit);
  const total = counts[status];
  const areaCounts = counts.byArea[status];

  const list =
    rows.length === 0 ? (
      <p className="text-muted-foreground py-8 text-center text-sm">
        {q || area !== "all"
          ? labels.noMatch
          : status === "snoozed"
            ? labels.snoozedEmpty
            : labels.empty}
      </p>
    ) : (
      <>
        <div className="hidden overflow-x-auto md:block">
          <Table>
            <TableHeader>
              <tr>
                <TableHead>{labels.item}</TableHead>
                <TableHead>{labels.property}</TableHead>
                <TableHead className="hidden lg:table-cell">{labels.area}</TableHead>
                <TableHead>{labels.due}</TableHead>
                <TableHead>{labels.owner}</TableHead>
                <TableHead>{labels.priority}</TableHead>
                <TableHead>
                  <span className="sr-only">{labels.action}</span>
                </TableHead>
              </tr>
            </TableHeader>
            <TableBody>
              {rows.map((r) => (
                <TableRow key={r.id} data-row>
                  <TableCell className={CELL}>
                    <ItemCell
                      icon={actionIcon(r.icon)}
                      tone={r.tone}
                      title={r.title}
                      subtitle={r.subtitle}
                    />
                  </TableCell>
                  <TableCell className={CELL}>{r.property}</TableCell>
                  <TableCell className={`${CELL} text-muted-foreground hidden lg:table-cell`}>
                    {r.areaLabel}
                  </TableCell>
                  <TableCell className={`${CELL} whitespace-nowrap`}>
                    <Due row={r} overdue={labels.overdue} />
                  </TableCell>
                  <TableCell className={CELL}>{r.owner}</TableCell>
                  <TableCell className={CELL}>
                    <Badge tone={PRIORITY_TONE[r.severity]}>{r.severityLabel}</Badge>
                  </TableCell>
                  <TableCell className={`${CELL} w-12 text-right`}>
                    <Link
                      href={r.href}
                      aria-label={labels.openItem[r.id]}
                      className="border-accent/40 text-accent-text hover:bg-tint inline-flex size-9 items-center justify-center rounded-full border"
                    >
                      <ChevronRight className="size-4" aria-hidden />
                    </Link>
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>
        <ul className="flex flex-col gap-1 md:hidden">
          {rows.map((r) => (
            <li key={r.id}>
              <Link
                href={r.href}
                className="hover:bg-tint/45 -mx-2 flex items-center gap-3 rounded-md px-2 py-3"
              >
                <ItemCell
                  icon={actionIcon(r.icon)}
                  tone={r.tone}
                  title={r.title}
                  subtitle={[
                    r.property,
                    r.overdue ? `${labels.overdue} ${r.dueLabel}` : r.dueLabel,
                    r.owner,
                  ]
                    .filter(Boolean)
                    .join(" · ")}
                  className="min-w-0 flex-1"
                />
                <Badge tone={PRIORITY_TONE[r.severity]}>{r.severityLabel}</Badge>
              </Link>
            </li>
          ))}
        </ul>
      </>
    );

  const heading = (
    <div className="flex flex-wrap items-center justify-between gap-3 pb-3">
      <h2 className="text-base leading-6 font-bold">
        {labels.title}
        <span className="text-muted-foreground ml-1.5 text-[13px] font-medium">
          {labels.counts}
        </span>
      </h2>
      {counts.open + counts.snoozed > 0 ? (
        <div>
          <label htmlFor={sortId} className="sr-only">
            {labels.sort}
          </label>
          <Select
            id={sortId}
            value={sort}
            onChange={(e) => setSort(e.target.value as "urgent" | "due")}
            className="h-9 w-auto rounded-md border px-3 pr-9 text-[13px]"
          >
            <option value="urgent">{labels.mostUrgent}</option>
            <option value="due">{labels.dueSoonest}</option>
          </Select>
        </div>
      ) : null}
    </div>
  );

  if (counts.open === 0 && counts.snoozed === 0) {
    return (
      <div>
        {heading}
        <EmptyState icon={ListChecks} title={labels.empty} body={labels.emptyHint} />
      </div>
    );
  }

  return (
    <div className="flex flex-col">
      {heading}
      <Tabs
        value={status}
        onValueChange={(v) => {
          setStatus(v as Status);
          setArea("all");
        }}
      >
        <TabsList aria-label={labels.status} className="-ml-1.25">
          <TabsTrigger value="open" count={counts.open}>
            {labels.open}
          </TabsTrigger>
          <TabsTrigger value="snoozed" count={counts.snoozed}>
            {labels.snoozed}
          </TabsTrigger>
        </TabsList>
        {(["open", "snoozed"] as const).map((s) => (
          <TabsContent key={s} value={s} forceMount className="data-[state=inactive]:hidden">
            {s === status ? (
              <Tabs value={area} onValueChange={(v) => setArea(v as AreaFilter)} className="mt-3">
                <TabsList variant="underline" aria-label={labels.areas}>
                  <TabsTrigger value="all" count={total}>
                    {labels.all}
                  </TabsTrigger>
                  {ACTION_AREAS.map((a) => (
                    <TabsTrigger key={a} value={a} count={areaCounts[a]}>
                      {labels.areaNames[a]}
                    </TabsTrigger>
                  ))}
                </TabsList>
                {(["all", ...ACTION_AREAS] as const).map((a) => (
                  <TabsContent
                    key={a}
                    value={a}
                    forceMount
                    className="data-[state=inactive]:hidden"
                  >
                    {a === area ? (
                      <>
                        <div className="flex flex-col gap-3 py-4 sm:flex-row sm:items-center">
                          <SearchField
                            id={searchId}
                            label={labels.search}
                            hideLabel
                            placeholder={labels.search}
                            value={query}
                            onChange={(e) => setQuery(e.target.value)}
                            className="flex-1"
                          />
                          {newTaskHref ? (
                            <Button variant="outline" asChild className="shrink-0">
                              <Link href={newTaskHref}>
                                <Plus aria-hidden />
                                {labels.newTask}
                              </Link>
                            </Button>
                          ) : null}
                        </div>
                        {list}
                      </>
                    ) : null}
                  </TabsContent>
                ))}
              </Tabs>
            ) : null}
          </TabsContent>
        ))}
      </Tabs>
      <Link
        href={seeAllHref}
        className="text-accent-text mt-4 self-end text-sm font-semibold hover:underline"
      >
        {labels.seeAll}
      </Link>
    </div>
  );
}

function Due({ row, overdue }: { row: NeedsRow; overdue: string }) {
  if (row.overdue)
    return (
      <span className="text-danger font-semibold">
        {overdue} {row.dueLabel}
      </span>
    );
  return <span>{row.dueLabel}</span>;
}
