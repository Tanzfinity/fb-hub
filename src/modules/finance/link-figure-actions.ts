"use server";

import type { ActionResult } from "@/core/action-result";
import { ActionError } from "@/core/server-action";
import { finance, read, refuse } from "./action-tools";
import { callAccounts } from "./link-call";
import { linkSchema, splitSchema, useSchema } from "./link-schemas";
import { problemIn } from "./links";
import { formatMonth } from "./months";

const CONNECT = ["finance.manage", "integrations.manage"] as const;

/** What Xero can split the accounts by: one of the day's checks, so it is asked only when somebody chooses that. */
export async function findSplits(_: ActionResult, fd: FormData): Promise<ActionResult> {
  return finance(
    fd,
    [...CONNECT],
    async ({ ws, supabase, t }) => {
      const { link } = await read(fd, linkSchema, t);
      const answer = await callAccounts(supabase, {
        action: "splits",
        org: ws.organisation.id,
        link,
      });
      if (answer?.splits) return { message: undefined, data: answer.splits };
      if (answer?.error === "refused" && answer.message) throw new ActionError(answer.message);
      throw new ActionError(t("links.figures.split.notFound"), { retry: true });
    },
    false,
  );
}

export async function saveSplit(_: ActionResult, fd: FormData): Promise<ActionResult> {
  return finance(fd, [...CONNECT], async ({ ws, supabase, t }) => {
    const v = await read(fd, splitSchema, t);
    const { error } = await supabase.rpc("fin_link_split", {
      p_org: ws.organisation.id,
      p_link: v.link,
      p_seen: v.seen,
      p_split: v.p_split,
    });
    if (error) return refuse(error, t);
    return { message: t("links.figures.split.saved") };
  });
}

/** Reading takes about a minute: 14 months, one after the other, and twice with a split. */
const READ_TIMEOUT = 90_000;

/** "Read now". Shows nothing of what was read: not everybody who may press it may see that. */
export async function readNow(_: ActionResult, fd: FormData): Promise<ActionResult> {
  return finance(fd, "finance.manage", async ({ ws, supabase, t }) => {
    const { link } = await read(fd, linkSchema, t);
    const answer = await callAccounts(
      supabase,
      { action: "read", org: ws.organisation.id, link },
      READ_TIMEOUT,
    );
    // It goes on there when this waits no longer.
    if (!answer) throw new ActionError(t("links.figures.now.slow"), { retry: true });
    if (answer.read) return { message: t("links.figures.now.done") };
    if (answer.error === "refused" && answer.message) throw new ActionError(answer.message);
    // What was read before the fault is there, so the page is shown again.
    return {
      status: "error",
      message: t(
        `links.figures.problem.${readProblem(answer.error) ?? "failed"}` as "links.figures.problem.busy",
      ),
    };
  });
}
const PROBLEMS = ["reading", "busy", "split_gone", "currency", "sign_in_again", "stopped"];
const readProblem = (v: string | undefined) =>
  v && PROBLEMS.includes(v) ? v : problemIn(v) === "not_set_up" ? "not_set_up" : null;

/** The month counts as it was shown: the database refuses when anything has changed since. */
export async function applyFigures(_: ActionResult, fd: FormData): Promise<ActionResult> {
  return finance(fd, ["finance.manage", "pay.manage"], async ({ ws, supabase, t, base }) => {
    const v = await read(fd, useSchema, t);
    const { data, error } = await supabase.rpc("fin_use_read", {
      p_org: ws.organisation.id,
      p_read: v.read,
      p_seen: v.seen,
      p_matches: v.choices,
      p_people: v.people,
    });
    if (error) return refuse(error, t);
    const done = data as { imported?: number; ended?: number; matched?: number } | null;
    if (done?.imported || done?.ended)
      return {
        message: t("links.figures.used", { month: formatMonth(v.month) }),
        next: {
          href: `${base}/finance/profit-and-loss?month=${v.month.slice(0, 7)}`,
          label: t("links.figures.openProfit"),
        },
      };
    return { message: t("links.figures.matchesSaved") };
  });
}
