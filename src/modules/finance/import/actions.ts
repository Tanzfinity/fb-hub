"use server";

import { createHash } from "node:crypto";
import type { ActionResult } from "@/core/action-result";
import { ActionError, type ActionContext, type Translate } from "@/core/server-action";
import { londonToday } from "@/core/time";
import { readAmountSheet, SpreadsheetError } from "@/lib/spreadsheet";
import { finance, read, refuse } from "../action-tools";
import { formatMonth } from "../months";
import { loadSetup } from "../data";
import {
  checkFileSchema,
  importPeopleSchema,
  importSchema,
  matchesSchema,
  removeImportSchema,
} from "../schemas";
import { accountLines, isTypedPay } from "../setup";
import { matchOf } from "./match";
import {
  ACCOUNTS_MAX_BYTES,
  ACCOUNTS_MAX_ROWS,
  answered,
  parseAccounts,
  readAmounts,
  type ParsedAccounts,
} from "./parse";
import {
  canSave,
  changedMatches,
  confirmation,
  monthsOf,
  rowsToSend,
  savedChoices,
  startingChoices,
  type Choices,
  type ImportCheck,
  type Preview,
} from "./preview";

/** Accounts can hold wages: importing and matching need both, and the database checks them again. */
const NEEDS = ["finance.manage", "pay.manage"] as const;

/** Reads the file into accounts. Nothing of the file is kept. */
async function readFile(t: Translate, file: File, month: string | null): Promise<ParsedAccounts> {
  const say = (key: string, names: string[] = []) => {
    const [file, chosen] = key.startsWith("title") ? names.map(formatMonth) : ["", ""];
    return new ActionError(t(`import.file.${key}`, { names: names.join(", "), file, chosen }));
  };
  if (file.size > ACCOUNTS_MAX_BYTES) throw say("tooBig");
  let sheet: Awaited<ReturnType<typeof readAmountSheet>>;
  try {
    sheet = await readAmountSheet(file, ACCOUNTS_MAX_ROWS);
  } catch (e) {
    throw e instanceof SpreadsheetError ? say(e.code, e.names) : say("unreadable");
  }
  const parsed = parseAccounts(sheet.rows, {
    today: londonToday(),
    month,
    unquoted: sheet.unquoted,
  });
  if ("problem" in parsed) throw say(parsed.problem, parsed.names);
  return parsed;
}

/** What was checked: the file's contents, the place and the chosen month. The file's name may change. */
const printOf = async (form: { file: File; locationId: string | null; month: string | null }) =>
  createHash("sha256")
    .update(JSON.stringify([form.locationId, form.month]))
    .update(Buffer.from(await form.file.arrayBuffer()))
    .digest("hex");

/**
 * What saving these accounts would do; nothing is saved. `choicesOf` gives the matches, once the saved ones are
 * known. They can change which way a file without a total is read, and then the months are compared again.
 */
async function look(
  { ws, supabase, t }: ActionContext,
  place: string | null,
  parsed: ParsedAccounts,
  choicesOf: (check: ImportCheck) => Choices,
): Promise<ImportCheck> {
  const ask = async (read: ReturnType<typeof readAmounts>) => {
    const { data, error } = await supabase.rpc("fin_import", {
      p_org: ws.organisation.id,
      p_location: place,
      p_file_name: "",
      p_accounts: rowsToSend(read, parsed.months),
      p_check: true,
    });
    if (error) return refuse(error, t);
    return data as unknown as ImportCheck;
  };
  const plain = readAmounts(parsed, () => null);
  const first = await ask(plain);
  const choices = choicesOf(first);
  const chosen = readAmounts(parsed, (key) => choices[key] ?? null);
  return chosen.mode === plain.mode ? first : ask(chosen);
}

/** The preview. */
export async function checkAccounts(_: ActionResult, fd: FormData): Promise<ActionResult> {
  return finance(
    fd,
    [...NEEDS],
    async (ctx) => {
      const form = await read(fd, checkFileSchema, ctx.t);
      const parsed = await readFile(ctx.t, form.file, form.month);
      const now = answered(parsed, form.answers);
      const lines = accountLines(await loadSetup(ctx.ws), form.locationId).map((l) => l.key);
      const check = await look(ctx, form.locationId, now, (c) => startingChoices(now, c, lines));
      const print = await printOf(form);
      return {
        message: "",
        data: { file: form.file.name, print, parsed, check } satisfies Preview,
      };
    },
    false,
  );
}

/** Saves what the preview showed: the same file is read again, and refused when anything has changed since. */
export async function importAccounts(_: ActionResult, fd: FormData): Promise<ActionResult> {
  return finance(fd, [...NEEDS], async (ctx) => {
    const { ws, supabase, t } = ctx;
    const form = await read(fd, importSchema, t);
    // Nobody can see in the numbers whether a column is a month or the year so far.
    if (!form.onlyMonth) throw new ActionError(t("import.confirmMonth"));
    const print = await printOf(form);
    const parsed = answered(await readFile(t, form.file, form.month), form.answers);
    if (parsed.questions.length) throw new ActionError(t("import.answerFirst"));
    const sent = Object.fromEntries(
      form.choices.map((m) => [m.key, m.line ? matchOf(m.line, m.area) : null]),
    );
    const choicesOf = (c: ImportCheck): Choices => {
      const saved = savedChoices(c);
      return Object.fromEntries(
        parsed.accounts.map(({ key }) => [key, key in sent ? sent[key] : (saved[key] ?? null)]),
      );
    };
    const now = await look(ctx, form.locationId, parsed, choicesOf);
    const choices = choicesOf(now);
    const preview = monthsOf(parsed, now, choices);
    const open = preview.months.filter(canSave);
    if (open.length === 0) throw new ActionError(t("import.noneOpen"));
    const months = open.map((m) => m.month);
    // The tick is for the file, place and months that the preview named: midnight, another tab or a new lock can
    // change them. It guards against an old screen, not against the person, who could tick for another file anyway:
    // so it isn't a signed secret.
    if (form.onlyMonth !== confirmation(print, months))
      throw new ActionError(t("import.changedSince"));
    const matches = changedMatches(choices, savedChoices(now));
    const people = Object.values(choices).some((m) => m && isTypedPay(m.line)) ? form.people : null;
    if (open.every((m) => m.state === "same") && matches.length === 0 && people === null)
      return { message: t("import.nothingChanged") };
    if (now.seen !== form.seen) throw new ActionError(t("import.changedSince"));
    if (!form.accept && open.some((m) => m.difference !== 0))
      throw new ActionError(t("import.confirmDifference"));
    const { error } = await supabase.rpc("fin_import", {
      p_org: ws.organisation.id,
      p_location: form.locationId,
      p_file_name: form.file.name,
      p_accounts: rowsToSend(preview, months),
      p_matches: matches,
      p_seen: form.seen,
      p_own: Object.fromEntries(open.flatMap((m) => (m.own === null ? [] : [[m.month, m.own]]))),
      p_people: people,
    });
    if (error) return refuse(error, t);
    const done = open.filter((m) => m.state !== "same").map((m) => formatMonth(m.month));
    return {
      message: done.length
        ? t("import.saved", { months: done.join(", ") })
        : t("import.matchesSaved"),
    };
  });
}

/** Matches of accounts that are already in. */
export async function saveMatches(_: ActionResult, fd: FormData): Promise<ActionResult> {
  return finance(fd, [...NEEDS], async ({ ws, supabase, t }) => {
    const form = await read(fd, matchesSchema, t);
    const { data, error } = await supabase.rpc("fin_match_accounts", {
      p_org: ws.organisation.id,
      p_location: form.locationId,
      p_matches: form.choices,
      p_seen: form.seen,
    });
    if (error) return refuse(error, t);
    return { message: t(data ? "import.matchesSaved" : "import.nothingChanged") };
  });
}

/** How many people the wages of accounts that are already in are for. */
export async function savePeople(_: ActionResult, fd: FormData): Promise<ActionResult> {
  return finance(fd, [...NEEDS], async ({ ws, supabase, t }) => {
    const form = await read(fd, importPeopleSchema, t);
    const { error } = await supabase.rpc("fin_set_import_people", {
      p_org: ws.organisation.id,
      p_import: form.id,
      p_people: form.people,
      p_seen: form.seen,
    });
    if (error) return refuse(error, t);
    return { message: t("import.peopleSaved") };
  });
}

/** Takes the accounts of a month away: the month goes back to Taventra Hub's own records. */
export async function removeAccounts(_: ActionResult, fd: FormData): Promise<ActionResult> {
  return finance(fd, [...NEEDS], async ({ ws, supabase, t }) => {
    const { id } = await read(fd, removeImportSchema, t);
    const { error } = await supabase.rpc("fin_remove_import", {
      p_org: ws.organisation.id,
      p_import: id,
    });
    if (error) return refuse(error, t);
    return { message: t("import.removed") };
  });
}
