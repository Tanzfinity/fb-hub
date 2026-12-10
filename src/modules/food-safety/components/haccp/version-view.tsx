import { getTranslations } from "next-intl/server";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
  TableRowHead,
} from "@/components/ui/data-table";
import { Badge } from "@/components/ui/feedback";
import { TableScroll } from "@/components/ui/table-scroll";
import type { CcpMonitoring } from "../../haccp/data";
import type { HaccpDraft } from "../../haccp/template";

type Named = Map<string, string>;

/**
 * A HACCP version, read-only: scope, prerequisites, the numbered process flow with hazards,
 * and the critical control points table. With monitoring, each CCP shows its records for the
 * last 7 and 30 days, problems in red (paired with words, never colour alone).
 */
export async function HaccpVersionView({
  draft,
  ccpIds,
  linkNames,
  monitoring,
}: {
  draft: HaccpDraft;
  ccpIds: (string | null)[];
  linkNames: Named;
  monitoring?: { week: Map<string, CcpMonitoring>; month: Map<string, CcpMonitoring> };
}) {
  const t = await getTranslations("foodSafety.haccp");
  const ccps = draft.steps
    .map((step, i) => ({ step, i, id: ccpIds[i] }))
    .filter((x) => x.step.ccp !== null);
  const linkLabel = (type: string, id: string | null) =>
    type === "deliveries"
      ? t("builder.ccp.deliveries")
      : (linkNames.get(id ?? "") ?? t("removedRecord"));
  const cell = (m: CcpMonitoring | undefined) => {
    if (!m) return <span className="text-muted-foreground">—</span>;
    const missing = Math.max(m.expected - m.recorded, 0);
    return (
      <span className="flex flex-col gap-0.5">
        <span className="tabular-nums">
          {t("monitoring.recorded", { recorded: m.recorded, expected: m.expected })}
        </span>
        {m.problems ? (
          <span className="text-danger text-xs font-bold">
            {[
              missing ? t("monitoring.missing", { count: missing }) : null,
              m.outOfRange ? t("monitoring.outOfRange", { count: m.outOfRange }) : null,
              m.missedCleaning ? t("monitoring.missedCleaning", { count: m.missedCleaning }) : null,
              m.rejectedDeliveries
                ? t("monitoring.rejected", { count: m.rejectedDeliveries })
                : null,
            ]
              .filter(Boolean)
              .join(" · ")}
          </span>
        ) : (
          <span className="text-muted-foreground text-xs">{t("monitoring.noProblems")}</span>
        )}
      </span>
    );
  };

  return (
    <div className="flex flex-col gap-6">
      <Card>
        <CardHeader>
          <CardTitle>{t("builder.scopeHeading")}</CardTitle>
        </CardHeader>
        <CardContent className="flex flex-col gap-3 text-sm">
          <p className="whitespace-pre-line">{draft.scope || "—"}</p>
          <p>
            <span className="font-semibold">{t("builder.guide")}: </span>
            {t(`guides.${draft.guide}`)}
          </p>
          <div>
            <p className="font-semibold">{t("builder.prerequisites")}</p>
            <ul className="mt-1 flex flex-col gap-1">
              {(["cleaning", "training", "equipment"] as const).map((k) => (
                <li key={k}>
                  {t(`builder.prereq.${k}`)}:{" "}
                  {draft.prerequisites[k] ? t("prereqYes") : t("prereqNo")}
                </li>
              ))}
              {draft.prerequisites.pest_control ? (
                <li>
                  {t("builder.prereq.pestControl")}: {draft.prerequisites.pest_control}
                </li>
              ) : null}
            </ul>
          </div>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>{t("flowHeading")}</CardTitle>
        </CardHeader>
        <CardContent>
          <ol className="flex flex-col gap-4">
            {draft.steps.map((step, i) => (
              <li
                key={i}
                className="border-border flex flex-col gap-2 border-b pb-4 last:border-b-0"
              >
                <span className="flex flex-wrap items-center gap-2">
                  <span className="text-muted-foreground font-bold tabular-nums">{i + 1}.</span>
                  <span className="font-semibold">{step.name}</span>
                  {step.ccp ? <Badge tone="info">{t("ccpBadge")}</Badge> : null}
                </span>
                {step.description ? <p className="text-sm">{step.description}</p> : null}
                {step.hazards.length ? (
                  <ul className="flex flex-col gap-1 text-sm">
                    {step.hazards.map((h, j) => (
                      <li key={j}>
                        <span className="font-semibold">{t(`hazardTypes.${h.type}`)}: </span>
                        {h.description}
                        {h.control ? (
                          <span className="text-muted-foreground"> — {h.control}</span>
                        ) : null}
                      </li>
                    ))}
                  </ul>
                ) : null}
              </li>
            ))}
          </ol>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>{t("ccpHeading")}</CardTitle>
        </CardHeader>
        <CardContent className="p-0 sm:p-0">
          {ccps.length ? (
            <TableScroll label={t("ccpTableLabel")}>
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>{t("columns.step")}</TableHead>
                    <TableHead>{t("builder.ccp.criticalLimit")}</TableHead>
                    <TableHead>{t("columns.monitoring")}</TableHead>
                    <TableHead>{t("builder.ccp.correctiveAction")}</TableHead>
                    <TableHead>{t("builder.ccp.records")}</TableHead>
                    {monitoring ? (
                      <>
                        <TableHead>{t("columns.last7")}</TableHead>
                        <TableHead>{t("columns.last30")}</TableHead>
                      </>
                    ) : null}
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {ccps.map(({ step, i, id }) => {
                    const ccp = step.ccp!;
                    const week = id ? monitoring?.week.get(id) : undefined;
                    const month = id ? monitoring?.month.get(id) : undefined;
                    return (
                      <TableRow key={i} tone={week?.problems ? "danger" : undefined}>
                        <TableRowHead>
                          {i + 1}. {step.name}
                        </TableRowHead>
                        <TableCell className="min-w-56">{ccp.critical_limit}</TableCell>
                        <TableCell className="min-w-56">
                          {ccp.monitoring}
                          <span className="text-muted-foreground block text-xs">
                            {[ccp.frequency, ccp.responsible].filter(Boolean).join(" · ")}
                          </span>
                        </TableCell>
                        <TableCell className="min-w-56">
                          {ccp.corrective_action}
                          {ccp.verification ? (
                            <span className="text-muted-foreground block text-xs">
                              {t("verificationShort", { text: ccp.verification })}
                            </span>
                          ) : null}
                        </TableCell>
                        <TableCell className="min-w-40">
                          {ccp.links.length
                            ? ccp.links.map((l) => linkLabel(l.type, l.id)).join(", ")
                            : "—"}
                        </TableCell>
                        {monitoring ? (
                          <>
                            <TableCell className="min-w-40">{cell(week)}</TableCell>
                            <TableCell className="min-w-40">{cell(month)}</TableCell>
                          </>
                        ) : null}
                      </TableRow>
                    );
                  })}
                </TableBody>
              </Table>
            </TableScroll>
          ) : (
            <p className="text-muted-foreground p-4 text-sm sm:p-6">{t("noCcps")}</p>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
