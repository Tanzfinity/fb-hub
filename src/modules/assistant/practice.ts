import "server-only";
import type { Translate } from "@/core/server-action";
import { formatClock, formatDate, formatDateTime } from "@/core/time";
import {
  clip,
  MAX_SUGGESTIONS,
  pickExcerpt,
  type AnswerSection,
  type CopilotTopic,
  type Source,
  type Suggestion,
} from "./constants";
import type { CopilotRecords } from "./records";

/**
 * Practice mode: answers put together from the business's own records with no AI service.
 * The wording is fixed (from the messages file); the content is the record itself.
 */

export type SopHit = { document_id: string; title: string; body: string };

export function practiceSopAnswer(
  t: Translate,
  base: string,
  question: string,
  hits: SopHit[],
): { paragraphs: string[]; sections: AnswerSection[]; sources: Source[]; found: boolean } {
  const sources = hits.map((h) => ({ title: h.title, href: `${base}/sops/${h.document_id}` }));
  if (!hits.length) {
    return { paragraphs: [t("sop.noSource")], sections: [], sources, found: false };
  }
  const best = hits[0];
  const excerpt = pickExcerpt(best.body, question);
  return {
    paragraphs: [t("sop.fromSop", { title: best.title })],
    sections: [
      {
        heading: excerpt.heading,
        lines: excerpt.steps.length ? excerpt.steps : [t("sop.openFull")],
        href: `${base}/sops/${best.document_id}`,
      },
    ],
    sources,
    found: true,
  };
}

export function practiceCopilotAnswer(
  t: Translate,
  base: string,
  topics: CopilotTopic[],
  r: CopilotRecords,
): {
  paragraphs: string[];
  sections: AnswerSection[];
  sources: Source[];
  suggestions: Suggestion[];
} {
  const paragraphs: string[] = [];
  const sections: AnswerSection[] = [];
  const sources: Source[] = [];
  const want = new Set(topics);

  if (want.has("attention") && r.attention) {
    const urgent = r.attention.filter((i) => i.severity === 1).length;
    paragraphs.push(
      r.attention.length
        ? t("copilot.attentionCount", { count: r.attention.length, urgent })
        : t("copilot.attentionNone"),
    );
    if (r.attention.length) {
      sections.push({
        heading: t("copilot.attentionHeading"),
        lines: r.attention
          .slice(0, 6)
          .map((i) =>
            [
              i.title,
              i.detail,
              i.due_at ? t("copilot.dueAt", { when: formatDateTime(i.due_at) }) : null,
            ]
              .filter(Boolean)
              .join(" · "),
          ),
        href: `${base}/actions`,
      });
      sources.push({ title: t("copilot.sourceActions"), href: `${base}/actions` });
    }
  }

  if (want.has("tasks")) {
    if (!r.tasks) paragraphs.push(t("copilot.tasksOff"));
    else if (!r.tasks.length) paragraphs.push(t("copilot.tasksNone"));
    else {
      paragraphs.push(t("copilot.tasksCount", { count: r.tasks.length }));
      sections.push({
        heading: t("copilot.tasksHeading"),
        lines: r.tasks.map((x) =>
          x.due_at
            ? `${x.title} · ${t("copilot.dueAt", { when: formatDateTime(x.due_at) })}`
            : x.title,
        ),
        href: `${base}/tasks`,
      });
      sources.push({ title: t("copilot.sourceTasks"), href: `${base}/tasks` });
    }
  }

  if (want.has("events")) {
    if (!r.events) paragraphs.push(t("copilot.eventsOff"));
    else if (!r.events.length) paragraphs.push(t("copilot.eventsNone"));
    else {
      paragraphs.push(t("copilot.eventsCount", { count: r.events.length }));
      sections.push({
        heading: t("copilot.eventsHeading"),
        lines: r.events.map((e) =>
          t("copilot.eventLine", {
            title: e.title,
            date: formatDate(e.starts_at),
            time: formatClock(e.starts_at),
            guests: e.guests,
          }),
        ),
        href: `${base}/events`,
      });
      sources.push({ title: t("copilot.sourceEvents"), href: `${base}/events` });
    }
  }

  if (want.has("stock")) {
    if (!r.stock) paragraphs.push(t("copilot.stockOff"));
    else if (!r.stock.length) paragraphs.push(t("copilot.stockNone"));
    else {
      paragraphs.push(t("copilot.stockCount", { count: r.stock.length }));
      sections.push({
        heading: t("copilot.stockHeading"),
        lines: r.stock.map((s) =>
          s.on_hand <= 0
            ? t("copilot.stockOut", { name: s.name })
            : t("copilot.stockLow", {
                name: s.name,
                onHand: s.on_hand,
                reorder: s.reorder_level ?? 0,
              }),
        ),
        href: `${base}/stock?view=low`,
      });
      sources.push({ title: t("copilot.sourceStock"), href: `${base}/stock?view=low` });
    }
  }

  if (want.has("shifts")) {
    if (!r.shifts) paragraphs.push(t("copilot.shiftsOff"));
    else if (!r.shifts.total) paragraphs.push(t("copilot.shiftsNone"));
    else {
      paragraphs.push(
        t("copilot.shiftsCount", {
          count: r.shifts.total,
          open: r.shifts.open,
          first: r.shifts.first_start ? formatClock(r.shifts.first_start) : "–",
        }),
      );
      sources.push({ title: t("copilot.sourceRota"), href: `${base}/rota` });
    }
  }

  return { paragraphs, sections, sources, suggestions: suggestionsFrom(t, r) };
}

/** Follow-up tasks for the most urgent Action Centre items. */
export function suggestionsFrom(t: Translate, r: CopilotRecords): Suggestion[] {
  return (r.attention ?? [])
    .filter((i) => i.severity === 1)
    .slice(0, MAX_SUGGESTIONS)
    .map((i) => ({
      key: `${i.kind}:${i.ref_id}`,
      title: clip(t("copilot.followUp", { title: i.title }), 190),
      detail: i.detail ? clip(i.detail, 500) : null,
    }));
}
