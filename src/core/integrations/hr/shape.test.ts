import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { HR_KINDS, HR_SHAPE, pickAllowed, type Direction } from "./shape";

const sql = readFileSync(
  new URL("../../../../supabase/migrations/20270117080200_hr_partner_fields.sql", import.meta.url),
  "utf8",
);

/** The fields the migration puts in private.hr_partner_shape, as "kind dir key class type". */
function seeded(): string[] {
  const out: string[] = [];
  for (const m of sql.matchAll(
    /^ {2}\('(payroll|pension|health_scheme|job_board|applicant_system)', '(out|in)', (\d+), '(\w+)', '(\w+)', '[\w.]+', '(\w+)'\)/gm,
  ))
    out.push([m[1], m[2], m[4], m[5], m[6]].join(" "));
  for (const m of sql.matchAll(/^ {2}\('(out|in)', \d+, '(\w+)', '(\w+)', '[\w.]+', '(\w+)'\)/gm)) {
    out.push(`job_board ${m[1]} ${m[2]} ${m[3]} ${m[4]}`);
    out.push(`applicant_system ${m[1]} ${m[2]} ${m[3]} ${m[4]}`);
  }
  return out.sort();
}

describe("the one layout", () => {
  it("is the same in the app and in the database", () => {
    const code = HR_KINDS.flatMap((kind) =>
      (["out", "in"] as Direction[]).flatMap((dir) =>
        HR_SHAPE[kind][dir].map((x) => [kind, dir, x.key, x.class, x.type].join(" ")),
      ),
    ).sort();
    expect(seeded().length).toBeGreaterThan(50);
    expect(code).toEqual(seeded());
  });

  it("has no field for a bank account, a reason for being ill or a claim", () => {
    const keys = HR_KINDS.flatMap((k) => [...HR_SHAPE[k].out, ...HR_SHAPE[k].in]).map((x) => x.key);
    expect(keys.filter((k) => /bank|account|sort|iban|card|illness|claim|amount/.test(k))).toEqual(
      [],
    );
    expect(HR_SHAPE.health_scheme.out.map((x) => x.key)).toEqual([
      "person_ref",
      "name",
      "joined_on",
      "left_on",
    ]);
  });

  it("lets only allowed fields of the layout through, whatever is asked", () => {
    const row = {
      name: "Pat Practice",
      ni_number: "QQ123456C",
      bank_number: "1",
      worked_minutes: 60,
      birth_on: { toString: () => "x" },
      __proto__: { tips_pence: 5 },
    };
    expect(
      pickAllowed("payroll", "out", row, ["name", "bank_number", "birth_on", "tips_pence"]),
    ).toEqual({ name: "Pat Practice", birth_on: null });
    expect(pickAllowed("payroll", "out", row, [])).toEqual({});
  });
});
