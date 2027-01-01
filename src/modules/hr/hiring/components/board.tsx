"use client";

import { useState, useTransition } from "react";
import { useTranslations } from "next-intl";
import { useNotice } from "@/components/forms/notices";
import { useKeep } from "@/components/forms/use-keep";
import { Button } from "@/components/ui/button";
import { Alert } from "@/components/ui/feedback";
import Link from "@/components/ui/link";
import { formatDate } from "@/core/time";
import { cn } from "@/lib/utils";
import { moveApplicant } from "../actions";
import { COLUMNS, MOVES, type BoardApplicant, type Stage } from "../shared";

type Move = (typeof MOVES)[number];
const canMove = (stage: Stage): stage is Move => (MOVES as readonly string[]).includes(stage);

/**
 * New, Shortlist, Interview, Offer, Hired: in the order people applied, never by a score. A card is
 * moved by a person, with its Move buttons or by dragging. An offer and a hire are made on the
 * applicant's own page.
 */
export function HiringBoard({
  orgSlug,
  applicants,
  open,
}: {
  orgSlug: string;
  applicants: BoardApplicant[];
  /** Cards can be moved only while the vacancy is open. */
  open: boolean;
}) {
  const t = useTranslations("hr.hiring");
  const keep = useKeep();
  const notice = useNotice();
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const [over, setOver] = useState<Move | null>(null);

  const move = (a: BoardApplicant, stage: Move) =>
    start(async () => {
      setError(null);
      const fd = new FormData();
      fd.set("orgSlug", orgSlug);
      fd.set("applicantId", a.id);
      fd.set("seen", String(a.version));
      fd.set("stage", stage);
      const r = await keep(() => moveApplicant({}, fd));
      if (r.status === "error") setError(r.message ?? null);
      else notice?.(t("board.moved", { name: a.name, stage: t(`stages.${stage}`) }));
    });
  const line = (a: BoardApplicant) =>
    a.stage === "interview" && a.interview
      ? `${formatDate(a.interview.on)}, ${a.interview.at}`
      : a.stage === "offer" && a.offer_on
        ? t(
            a.offer_state === "waiting" || a.offer_state === "refused"
              ? `board.offer_${a.offer_state}`
              : "board.offerMade",
            { date: formatDate(a.offer_on) },
          )
        : a.stage === "hired"
          ? a.joined_on
            ? t("board.joined", { date: formatDate(a.joined_on) })
            : a.starts_on
              ? t("board.starts", { date: formatDate(a.starts_on) })
              : ""
          : t("board.applied", { date: formatDate(a.applied_on) });

  return (
    <div className="flex flex-col gap-3">
      {error ? <Alert tone="danger">{error}</Alert> : null}
      <div className="grid gap-3 lg:grid-cols-5" aria-busy={pending}>
        {COLUMNS.map((stage) => {
          const cards = applicants.filter((a) => a.stage === stage);
          const target = open && canMove(stage) ? stage : null;
          return (
            <section
              key={stage}
              aria-labelledby={`stage-${stage}`}
              onDragOver={(e) => {
                if (!target) return;
                e.preventDefault();
                setOver(target);
              }}
              onDragLeave={() => setOver(null)}
              onDrop={(e) => {
                setOver(null);
                const a = applicants.find((x) => x.id === e.dataTransfer.getData("text/plain"));
                if (target && a && canMove(a.stage) && a.stage !== target) move(a, target);
              }}
              className={cn(
                "bg-surface-muted border-border flex min-w-0 flex-col gap-2 rounded-(--radius-box) border p-3",
                over && over === target && "outline-ring outline-2",
              )}
            >
              <h2
                id={`stage-${stage}`}
                className="flex items-center justify-between gap-2 px-1 font-bold"
              >
                {t(`stages.${stage}`)}
                <span className="text-muted-foreground font-semibold tabular-nums">
                  {cards.length}
                </span>
              </h2>
              {cards.length ? (
                <ul className="flex flex-col gap-2">
                  {cards.map((a) => (
                    <li
                      key={a.id}
                      draggable={open && canMove(a.stage) && !pending}
                      onDragStart={(e) => e.dataTransfer.setData("text/plain", a.id)}
                      className="border-border bg-surface flex min-w-0 flex-col rounded-(--radius-box) border px-3 py-2"
                    >
                      <Link
                        href={`/app/${orgSlug}/staff/hiring/${a.id}`}
                        // Opening somebody's details is written in the log.
                        prefetch={false}
                        draggable={false}
                        className="flex min-h-11 flex-col justify-center hover:underline"
                      >
                        <span className="font-semibold break-words">{a.name}</span>
                        <span className="text-muted-foreground text-sm">{line(a)}</span>
                      </Link>
                      {open && canMove(a.stage) ? (
                        <details>
                          <summary className="text-accent-text flex min-h-11 cursor-pointer items-center text-sm font-bold">
                            {t("board.move")}
                            <span className="sr-only">, {a.name}</span>
                          </summary>
                          <div className="flex flex-col items-stretch gap-2 pb-2">
                            {MOVES.filter((m) => m !== a.stage).map((m) => (
                              <Button
                                key={m}
                                type="button"
                                size="sm"
                                variant="secondary"
                                disabled={pending}
                                onClick={() => move(a, m)}
                              >
                                <span>
                                  {t(`stages.${m}`)}
                                  <span className="sr-only">, {a.name}</span>
                                </span>
                              </Button>
                            ))}
                          </div>
                        </details>
                      ) : null}
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="text-muted-foreground px-1 text-sm">{t("board.nobody")}</p>
              )}
            </section>
          );
        })}
      </div>
    </div>
  );
}
