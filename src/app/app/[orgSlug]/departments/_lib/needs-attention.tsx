"use client";

import { useEffect, useState } from "react";
import { useTranslations } from "next-intl";
import { ListChecks } from "lucide-react";
import { actionIcon } from "@/components/action-centre/action-icons";
import { useSharedNeeds } from "@/components/app-shell/needs-provider";
import { needsStore, type NeedsState } from "@/components/app-shell/needs-store";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Alert, Badge, Skeleton } from "@/components/ui/feedback";
import Link from "@/components/ui/link";
import { ListRow, ListRows } from "@/components/ui/list-row";
import { actionRowView } from "@/core/action-centre";
import { overdueLabel } from "@/core/late-by";
import { whenSettled } from "./when-settled";

export type NeedsWords = {
  title: string;
  intro: string;
  loading: string;
  failed: string;
  tryAgain: string;
  tryingAgain: string;
  empty: string;
  seeAll: string;
  /** "{count}" is replaced. */
  count: string;
};

const SHOWN = 5;
const HEADING = "dept-needs";
const RETRY = "dept-needs-retry";

/**
 * "Needs attention": the person's open Action Centre items, read by the browser once the page is
 * on screen, so a slow or failed Action Centre never holds up anything else. The read goes
 * through the shared store: the header and tabs use the same answer, whoever asks first, and it
 * gives up by itself. A failure is said as one and only "Try again" reads again. Leaving the
 * page before the read cancels it; one already under way is kept for the next page's header.
 */
export function NeedsAttention({ actionsUrl, words }: { actionsUrl: string; words: NeedsWords }) {
  const { state, ensure, retry: again } = useSharedNeeds();
  const [retrying, setRetrying] = useState(false);

  // Every visit asks afresh, but not when a dropdown already did since the page was opened.
  useEffect(() => {
    const opened = Date.now();
    return whenSettled(() => {
      if (!answeredSince(needsStore.get(), opened)) void ensure({ fresh: true });
    });
  }, [ensure]);

  const retry = async () => {
    if (retrying) return;
    setRetrying(true);
    await again();
    // The button goes away once the list is there: keep the person's place on the card.
    if (needsStore.get().status === "ready" && document.activeElement?.id === RETRY)
      document.getElementById(HEADING)?.focus();
    setRetrying(false);
  };

  return (
    <NeedsView
      state={state}
      retrying={retrying}
      onRetry={() => void retry()}
      actionsUrl={actionsUrl}
      words={words}
    />
  );
}

/** Whether an answer (or a failure) has come in since then. */
export function answeredSince(state: NeedsState, since: number): boolean {
  return (state.status === "ready" || state.status === "failed") && state.at >= since;
}

/** The card for each state; no reads of its own, so every state can be tested. */
export function NeedsView({
  state,
  retrying,
  onRetry,
  actionsUrl,
  words,
}: {
  state: NeedsState;
  retrying: boolean;
  onRetry: () => void;
  actionsUrl: string;
  words: NeedsWords;
}) {
  const t = useTranslations("actionCentre");
  const tc = useTranslations("common");
  const failed = retrying || state.status === "failed";
  const now = state.status === "ready" ? state.at : 0;
  const open =
    state.status === "ready"
      ? state.items.filter((i) => !(i.snoozed_until && Date.parse(i.snoozed_until) > now))
      : [];
  const countText = words.count.replace("{count}", String(open.length));
  const said = retrying
    ? words.tryingAgain
    : state.status === "failed"
      ? words.failed
      : state.status === "ready"
        ? open.length
          ? countText
          : words.empty
        : "";

  return (
    <Card role="region" aria-labelledby={HEADING}>
      <CardHeader
        className="pb-3"
        action={
          <Link
            href={actionsUrl}
            className="text-accent-text inline-flex min-h-11 items-center text-sm font-semibold hover:underline"
          >
            {words.seeAll}
          </Link>
        }
      >
        <CardTitle id={HEADING} tabIndex={-1} className="flex items-center gap-2 outline-none">
          <ListChecks className="text-accent-text size-5" aria-hidden />
          {words.title}
          {!failed && open.length ? <Badge tone="neutral">{open.length}</Badge> : null}
        </CardTitle>
        <p className="text-muted-foreground text-sm">{words.intro}</p>
      </CardHeader>
      <CardContent className="flex flex-col items-start gap-3">
        <p role="status" className="sr-only">
          {said}
        </p>
        {failed ? (
          <>
            <Alert tone="warning" live={false} className="w-full">
              {words.failed}
            </Alert>
            <Button
              id={RETRY}
              type="button"
              variant="secondary"
              className="min-h-11"
              aria-disabled={retrying}
              onClick={onRetry}
            >
              {retrying ? words.tryingAgain : words.tryAgain}
            </Button>
          </>
        ) : state.status !== "ready" ? (
          <div data-needs="loading" className="flex w-full flex-col gap-2">
            <p className="text-muted-foreground text-sm">{words.loading}</p>
            <Skeleton className="h-14 w-full rounded-[14px]" />
            <Skeleton className="h-14 w-full rounded-[14px]" />
          </div>
        ) : open.length === 0 ? (
          <p className="text-muted-foreground text-sm">{words.empty}</p>
        ) : (
          <ListRows label={words.title} className="w-full">
            {open.slice(0, SHOWN).map((i) => {
              const view = actionRowView(i, now);
              return (
                <ListRow
                  key={`${i.kind}:${i.ref_id}`}
                  href={i.link}
                  icon={actionIcon(i.kind)}
                  tone={view.tone}
                  fullTitle
                  title={
                    t.has(`kinds.${i.kind}` as never)
                      ? `${t(`kinds.${i.kind}` as never)}: ${i.title}`
                      : i.title
                  }
                  meta={[view.late ? overdueLabel(view.late, tc) : null, i.detail]
                    .filter(Boolean)
                    .join(" · ")}
                  status={{ label: t(`severity.${i.severity}` as never), tone: view.pill }}
                />
              );
            })}
          </ListRows>
        )}
      </CardContent>
    </Card>
  );
}
