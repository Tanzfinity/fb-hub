import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { HR_KINDS, HR_SHAPE, SHAPE_VERSION } from "@/core/integrations/hr/shape";
import { parseCsv } from "@/lib/spreadsheet-parse";
import {
  exampleFile,
  MAX_FILE_BYTES,
  MAX_FILE_ROWS,
  readPartnerFile,
  writePartnerFile,
  type PartnerFile,
} from "./files";

const bytes = (s: string) => new TextEncoder().encode(s);
const base: PartnerFile = {
  kind: "payroll",
  business: "11111111-1111-4111-8111-111111111111",
  batch: "22222222-2222-4222-8222-222222222222",
  from: "2026-11-01",
  to: "2026-11-30",
  fields: ["person_ref", "name", "payroll_number", "bonus_pence"],
  rows: [
    { person_ref: "p1", name: 'Ann "Annie" Lee, Jr', payroll_number: "007", bonus_pence: 1500 },
    { person_ref: "p2", name: "=HYPERLINK(1)", payroll_number: "+44", bonus_pence: null },
  ],
};
const answer = (
  rows: Record<string, unknown>[],
  change: (s: string) => string = (s) => s,
  format: "csv" | "json" = "csv",
) =>
  readPartnerFile(
    bytes(
      change(
        writePartnerFile(
          { ...base, fields: ["person_ref", "result", "reason", "pay_slip_on"], rows },
          format,
          "in",
        ),
      ),
    ),
    "payroll",
  );

describe("a file that goes out", () => {
  it("has a header, the allowed columns in the layout's order, and guarded formulas", () => {
    const lines = parseCsv(writePartnerFile(base, "csv"));
    expect(lines[0]).toEqual("layout version kind direction business batch from to".split(" "));
    expect(lines[1]).toEqual([
      "taventra-hr",
      "1",
      "payroll",
      "out",
      base.business,
      base.batch,
      "2026-11-01",
      "2026-11-30",
    ]);
    expect(lines[2]).toEqual(["person_ref", "name", "payroll_number", "bonus_pence"]);
    expect(lines[3]).toEqual(["p1", 'Ann "Annie" Lee, Jr', "007", "1500"]);
    expect(lines[4]).toEqual(["p2", "'=HYPERLINK(1)", "'+44", ""]);
  });

  it("never holds a field that isn't allowed, whatever the rows hold", () => {
    const rows = [{ ...base.rows[0], ni_number: "QQ123456C", bank_number: "12345678" }];
    for (const format of ["csv", "json"] as const) {
      const text = writePartnerFile(
        { ...base, fields: [...base.fields, "bank_number"], rows },
        format,
      );
      expect(text).not.toMatch(/ni_number|QQ123456C|bank|12345678/);
    }
  });
});

describe("a file that comes in", () => {
  it("comes back as it was sent, from CSV and JSON, with an Excel date read the UK way", () => {
    const rows = [
      { person_ref: "p1", result: "received", pay_slip_on: "2026-12-05" },
      { person_ref: "p2", result: "refused", reason: "no_payroll_number" },
    ];
    for (const format of ["csv", "json"] as const)
      expect(answer(rows, undefined, format)).toEqual({
        ok: true,
        kind: "payroll",
        business: base.business,
        batch: base.batch,
        rows,
        ignored: 0,
      });
    expect(answer(rows, (s) => s.replace("2026-12-05", "05/12/2026"))).toMatchObject({ rows });
  });

  it("keeps a formula as words and takes off only the guard", () => {
    expect(answer([{ person_ref: "=1+1", result: "@SUM(A1)" }])).toMatchObject({
      rows: [{ person_ref: "=1+1", result: "@SUM(A1)" }],
    });
    expect(answer([{ person_ref: "'quoted", result: "received" }])).toMatchObject({
      rows: [{ person_ref: "'quoted" }],
    });
  });

  it("says how many columns it did not read, and never passes them on", () => {
    const r = readPartnerFile(
      bytes(
        JSON.stringify({
          ...JSON.parse(exampleFile("payroll", "in", "json")),
          rows: [{ person_ref: "p1", result: "received", net_pay: "1234.56", bank: "1" }],
        }),
      ),
      "payroll",
    );
    expect(r).toMatchObject({ ignored: 2, rows: [{ person_ref: "p1", result: "received" }] });
    expect(JSON.stringify(r)).not.toContain("1234.56");
  });

  it("refuses another layout, version, kind or direction, by name", () => {
    const rows = [{ person_ref: "p1", result: "received" }];
    const problem = (change: (s: string) => string, format: "csv" | "json" = "csv") =>
      answer(rows, change, format);
    expect(problem((s) => s.replace("taventra-hr", "acme"))).toEqual({
      ok: false,
      problem: "notOurs",
    });
    expect(problem((s) => s.replace("taventra-hr,1,", "taventra-hr,2,"))).toEqual({
      ok: false,
      problem: "wrongVersion",
    });
    expect(problem((s) => s.replace('"version": 1', '"version": "one"'), "json")).toEqual({
      ok: false,
      problem: "wrongVersion",
    });
    expect(problem((s) => s.replace(",payroll,in", ",pension,in"))).toEqual({
      ok: false,
      problem: "wrongKind",
    });
    expect(problem((s) => s.replace(",payroll,in", ",payroll,out"))).toEqual({
      ok: false,
      problem: "wrongWay",
    });
    expect(readPartnerFile(bytes("Name,Hours\r\nAnn,30\r\n"), "payroll")).toEqual({
      ok: false,
      problem: "notOurs",
    });
  });

  it("refuses a file that is too big, too long, empty, broken or not text", () => {
    const refused = (b: Uint8Array) => {
      const r = readPartnerFile(b, "payroll");
      return r.ok ? "read" : r.problem;
    };
    expect(refused(new Uint8Array(MAX_FILE_BYTES + 1))).toBe("tooBig");
    expect(refused(new Uint8Array())).toBe("empty");
    expect(refused(new Uint8Array([80, 75, 3, 4, 0, 0]))).toBe("notText");
    expect(refused(bytes('{"layout": "taventra-hr", '))).toBe("broken");
    expect(refused(bytes("[1, 2]"))).toBe("broken");
    expect(refused(bytes('{"rows": [1]}'))).toBe("broken");
    expect(answer([])).toEqual({ ok: false, problem: "empty" });
    expect(answer([{ person_ref: "p1" }], (s) => s.replace("p1", '"p1'))).toEqual({
      ok: false,
      problem: "broken",
    });
    expect(
      answer([{ person_ref: "p1" }], (s) => s.replace("result,reason", "result,result")),
    ).toEqual({
      ok: false,
      problem: "broken",
    });
    expect(answer([{ person_ref: "p1" }], (s) => s.replace("person_ref", "someone"))).toEqual({
      ok: false,
      problem: "missingColumn",
    });
    expect(answer([{ person_ref: "x".repeat(301) }])).toEqual({ ok: false, problem: "broken" });
    const many = Array.from({ length: MAX_FILE_ROWS + 1 }, (_, i) => ({ person_ref: `p${i}` }));
    for (const format of ["csv", "json"] as const) {
      expect(answer(many, undefined, format)).toEqual({ ok: false, problem: "tooMany" });
      expect(answer(many.slice(1), undefined, format)).toMatchObject({ ok: true });
    }
    expect(
      refused(
        bytes(
          `{"rows":[{"person_ref":{"a":1}}],"layout":"taventra-hr","version":1,"kind":"payroll","direction":"in"}`,
        ),
      ),
    ).toBe("broken");
  });

  it("reads what Excel on Windows saves", () => {
    const text = exampleFile("applicant_system", "in", "csv").replace("Dana", "Zoe").slice(1);
    const b = Uint8Array.from([...text].map((c) => c.charCodeAt(0)));
    b[text.indexOf("Zoe") + 2] = 0xeb; // ë in windows-1252
    expect(readPartnerFile(b, "applicant_system")).toMatchObject({
      rows: [{ name: "Zoë Practice" }],
    });
  });
});

describe("the examples", () => {
  it("cover every field, and an answer example can be read back", () => {
    for (const kind of HR_KINDS) {
      const out = JSON.parse(exampleFile(kind, "out", "json"));
      expect(Object.keys(out.rows[0])).toEqual(HR_SHAPE[kind].out.map((f) => f.key));
      expect(readPartnerFile(bytes(exampleFile(kind, "in", "csv")), kind)).toMatchObject({
        ok: true,
      });
    }
  });
});

it("the published page has every column of every kind, in order, and this version", () => {
  const page = readFileSync("docs/integrations/HR_PARTNER_FORMAT.md", "utf8");
  expect(page).toContain(`version ${SHAPE_VERSION}\n`);
  for (const kind of HR_KINDS) {
    const part = page.split(`(\`${kind}\`)`)[1]!.split("\n## ")[0]!;
    const columns = [...part.matchAll(/^\| `(\w+)`/gm)].map((m) => m[1]);
    expect(columns).toEqual([...HR_SHAPE[kind].out, ...HR_SHAPE[kind].in].map((f) => f.key));
  }
});
