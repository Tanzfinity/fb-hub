import { readdirSync, readFileSync } from "node:fs";
import { expect, it } from "vitest";
import messages from "@/messages/en-GB.json";
import { HR_LOG_ACTIONS } from "./log-actions";

it("has words for everything the database writes in the HR access log", () => {
  const dir = "supabase/migrations";
  const written = new Set<string>();
  for (const f of readdirSync(dir)) {
    const sql = readFileSync(`${dir}/${f}`, "utf8");
    for (const m of sql.matchAll(/hr_log\([^;]*?,\s*'([a-z_]+)'/g)) written.add(m[1]!);
  }
  expect(written.size).toBeGreaterThan(40);
  const missing = (list: readonly string[]) => [...written].filter((a) => !list.includes(a)).sort();
  expect(missing(HR_LOG_ACTIONS)).toEqual([]);
  expect(missing(Object.keys(messages.hr.log.actions))).toEqual([]);
});
