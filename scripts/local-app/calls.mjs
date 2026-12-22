#!/usr/bin/env node
// Database and Auth calls per page view, from the local app's request log. LOCAL TEST ONLY.
//   node scripts/local-app/calls.mjs                    # one line per user, page and kind (medians)
//   node scripts/local-app/calls.mjs --detail           # every page view with each call it made
//   node scripts/local-app/calls.mjs --user spa-manager --path /rota --type document --json
import fs from "node:fs";
import process from "node:process";
import { parseArgs } from "node:util";

const { values: options } = parseArgs({
  options: {
    log: { type: "string" },
    user: { type: "string" },
    path: { type: "string" },
    type: { type: "string" },
    detail: { type: "boolean" },
    json: { type: "boolean" },
  },
});
const databaseDir = process.env.TAVENTRA_DB_DIR;
const runDir = process.env.LOCAL_APP_RUN_DIR ?? (databaseDir && `${databaseDir}-app`);
const file = options.log ?? (runDir && `${runDir}/requests.jsonl`);
if (!file) {
  console.error(
    "Set LOCAL_APP_RUN_DIR (or TAVENTRA_DB_DIR) as for start.sh, or pass --log <file>.",
  );
  process.exit(1);
}

const entries = fs
  .readFileSync(file, "utf8")
  .split("\n")
  .filter(Boolean)
  .map((line) => JSON.parse(line));
const callsByPage = new Map();
for (const e of entries)
  if (e.kind === "call" && e.page) callsByPage.set(e.page, [...(callsByPage.get(e.page) ?? []), e]);

const views = entries
  .filter((e) => e.kind === "page")
  .map((page) => {
    const calls = (callsByPage.get(page.id) ?? []).sort((a, b) => a.at - b.at);
    const count = (...types) => calls.filter((c) => types.includes(c.type)).length;
    return {
      ...page,
      user: calls.find((c) => c.user)?.user?.split("@")[0] ?? "-",
      calls,
      database: count("table", "rpc"),
      auth: count("auth"),
      storage: count("storage"),
      failed: calls.filter((c) => c.status >= 400).length,
      dbMs: calls.reduce((sum, c) => sum + c.dbMs, 0),
    };
  })
  .filter(
    (v) =>
      (!options.user || v.user === options.user) &&
      (!options.path || v.path.includes(options.path)) &&
      (!options.type || v.type === options.type),
  );

const median = (numbers) => {
  const sorted = numbers.filter((n) => n !== undefined).sort((a, b) => a - b);
  if (!sorted.length) return null;
  const middle = sorted.length >> 1;
  const value = sorted.length % 2 ? sorted[middle] : (sorted[middle - 1] + sorted[middle]) / 2;
  return Math.round(value * 10) / 10;
};

if (options.detail) {
  if (options.json) console.log(JSON.stringify(views, null, 2));
  else
    for (const v of views) {
      console.log(
        `\n${v.user}  ${v.type}  ${v.method} ${v.path}  ${v.status}  first byte ${v.firstByteMs ?? "-"} ms, done ${v.ms} ms` +
          `  database ${v.database}, auth ${v.auth}, storage ${v.storage}`,
      );
      for (const c of v.calls)
        console.log(
          `  +${String(c.at - v.at).padStart(5)} ms  ${String(c.ms).padStart(7)} ms  ${c.status}  ${c.type.padEnd(7)} ` +
            `${c.method.padEnd(6)} ${c.name}  ${c.bytes} B${c.fault ? `  [fault: ${c.fault}]` : ""}${c.error ? `  [${c.error}]` : ""}`,
        );
    }
} else {
  const groups = new Map();
  for (const v of views) {
    const key = JSON.stringify([v.user, v.type, v.method, v.path]);
    groups.set(key, [...(groups.get(key) ?? []), v]);
  }
  const rows = [...groups.values()].map((g) => ({
    user: g[0].user,
    type: g[0].type,
    page: `${g[0].method} ${g[0].path}`,
    views: g.length,
    database: median(g.map((v) => v.database)),
    action_centre: median(g.map((v) => v.calls.filter((c) => c.name === "action_centre").length)),
    auth: median(g.map((v) => v.auth)),
    storage: median(g.map((v) => v.storage)),
    failed: median(g.map((v) => v.failed)),
    dbMs: median(g.map((v) => v.dbMs)),
    firstByteMs: median(g.map((v) => v.firstByteMs)),
    doneMs: median(g.map((v) => v.ms)),
  }));
  if (options.json) console.log(JSON.stringify(rows, null, 2));
  else console.table(rows);
}
const stray = entries.filter((e) => e.kind === "call" && !e.page).length;
if (!options.json)
  console.log(`${stray} call(s) came straight from a browser or script, not from a page.`);
