import { Card, CardContent } from "@/components/ui/card";
import { Badge } from "@/components/ui/feedback";
import { formatDate } from "@/core/time";
import { readerAnchorId } from "../anchor-id";
import type { Explanation } from "../analysis/explanation";
import type { Claim } from "../analysis/schema";

export type ExplanationLabels = {
  title: string;
  practice: string;
  live: string;
  points: string;
  duties: string;
  dates: string;
  stillToVerify: string;
  seeSection: (section: string) => string;
  dateKinds: Record<"in_force" | "deadline" | "consultation_closes" | "other", string>;
  infoOnly: string;
};

/**
 * The plain-English explanation of the current version. Every statement links to the section it
 * quotes; statements whose quote was not in the text were removed before it was recorded.
 * Rendered as text only.
 */
export function ExplanationCard({
  explanation,
  headings,
  labels,
}: {
  explanation: Explanation;
  headings: ReadonlyMap<string, string>;
  labels: ExplanationLabels;
}) {
  const { fields, method } = explanation;
  const links = (c: Claim) => (
    <span className="flex flex-wrap gap-x-3">
      {c.anchors.map((a) => (
        <a
          key={a}
          href={`#${readerAnchorId(a)}`}
          className="text-accent-text inline-flex min-h-11 items-center text-xs font-semibold hover:underline lg:min-h-8"
        >
          {labels.seeSection(headings.get(a) ?? a)}
        </a>
      ))}
    </span>
  );
  const list = (title: string, claims: Claim[]) =>
    claims.length ? (
      <div className="flex flex-col gap-2">
        <h3 className="text-sm font-bold">{title}</h3>
        <ul className="flex list-disc flex-col gap-2 pl-5 text-sm">
          {claims.map((c, i) => (
            <li key={i} className="break-words">
              {c.text}
              {links(c)}
            </li>
          ))}
        </ul>
      </div>
    ) : null;

  return (
    <Card>
      <CardContent className="flex flex-col gap-4 p-5">
        <div className="flex flex-wrap items-center gap-2">
          <h2 className="text-base font-bold">{labels.title}</h2>
          <Badge tone={method === "ai_live" ? "info" : "neutral"}>
            {method === "ai_live" ? labels.live : labels.practice}
          </Badge>
        </div>
        {list(labels.points, fields.points)}
        {list(labels.duties, fields.duties)}
        {fields.dates.length ? (
          <div className="flex flex-col gap-2">
            <h3 className="text-sm font-bold">{labels.dates}</h3>
            <ul className="flex list-disc flex-col gap-2 pl-5 text-sm">
              {fields.dates.map((d, i) => (
                <li key={i} className="break-words">
                  <span className="font-semibold">
                    {formatDate(d.date)} · {labels.dateKinds[d.kind]}:
                  </span>{" "}
                  {d.text}
                  {links(d)}
                </li>
              ))}
            </ul>
          </div>
        ) : null}
        {fields.still_to_verify.length ? (
          <div className="flex flex-col gap-2">
            <h3 className="text-sm font-bold">{labels.stillToVerify}</h3>
            <ul className="flex list-disc flex-col gap-1 pl-5 text-sm">
              {fields.still_to_verify.map((s, i) => (
                <li key={i} className="break-words">
                  {s}
                </li>
              ))}
            </ul>
          </div>
        ) : null}
        <p className="text-muted-foreground text-xs">{labels.infoOnly}</p>
      </CardContent>
    </Card>
  );
}
