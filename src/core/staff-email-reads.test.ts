import { readdirSync, readFileSync } from "node:fs";
import { join, relative } from "node:path";
import ts from "typescript";
import { describe, expect, it } from "vitest";
import messages from "@/messages/en-GB.json";

/**
 * Nobody reads a colleague's email address from `profiles` (owner, 22/12/2026): the column's grant
 * goes in release 2, and any query that names it, or asks for every column, then fails for everyone.
 * Use `staffEmails()` for addresses and "Unnamed colleague" for people with no name.
 */

const ROOT = join(__dirname, "../..");
const COLUMN = /\bemail\b|\*/;
/** profiles(…), profiles!hint(…), alias:profiles!inner(…); not staff_profiles(…). */
const EMBED = /(?<![\w.])profiles(?:!\w+)*\s*\(([^()]*)/g;

/** What is wrong with the way a source file reads `profiles`; empty when nothing is. */
function emailReads(source: string, name = "sample.ts"): string[] {
  const file = ts.createSourceFile(name, source, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
  const texts = new Map<string, string>();
  const found: string[] = [];
  const textOf = (node: ts.Node | undefined): string | null => {
    if (!node) return null;
    if (ts.isStringLiteralLike(node)) return node.text;
    if (ts.isTemplateExpression(node))
      return (
        node.head.text +
        node.templateSpans.map((s) => (textOf(s.expression) ?? "") + s.literal.text).join("")
      );
    if (ts.isIdentifier(node)) return texts.get(node.text) ?? null;
    return null;
  };
  const report = (node: ts.Node, what: string) =>
    found.push(`${name}:${file.getLineAndCharacterOfPosition(node.getStart()).line + 1} ${what}`);
  /** The table a chain of calls started from: supabase.from("profiles").select(…).eq(…). */
  const tableOf = (node: ts.Expression): string | null => {
    let at: ts.Expression = node;
    while (ts.isCallExpression(at) || ts.isPropertyAccessExpression(at)) {
      if (
        ts.isCallExpression(at) &&
        ts.isPropertyAccessExpression(at.expression) &&
        at.expression.name.text === "from"
      )
        return textOf(at.arguments[0]);
      at = at.expression;
    }
    return null;
  };
  const visit = (node: ts.Node) => {
    if (ts.isVariableDeclaration(node) && ts.isIdentifier(node.name)) {
      const text = textOf(node.initializer);
      if (text !== null) texts.set(node.name.text, text);
    }
    if (ts.isCallExpression(node) && ts.isPropertyAccessExpression(node.expression)) {
      const method = node.expression.name.text;
      if (method !== "from" && tableOf(node.expression.expression) === "profiles") {
        const text = textOf(node.arguments[0]);
        if (method === "select" && (text === null || COLUMN.test(text)))
          report(node, `selects ${text ?? "columns this check cannot read"}`);
        else if (method !== "select" && text !== null && /\bemail\b/.test(text))
          report(node, `uses email in ${method}()`);
      }
    }
    if (ts.isStringLiteralLike(node) || ts.isTemplateExpression(node)) {
      const text = textOf(node) ?? "";
      for (const m of text.matchAll(EMBED))
        if (COLUMN.test(m[1])) report(node, `embeds profiles(${m[1]})`);
      if (/\bprofiles\?\S*(\bemail\b|select=\*)/.test(text)) report(node, "asks the API for email");
    }
    ts.forEachChild(node, visit);
  };
  visit(file);
  return found;
}

function sources(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
    const path = join(dir, e.name);
    if (e.isDirectory()) return e.name === "node_modules" ? [] : sources(path);
    return /\.tsx?$/.test(e.name) && !/\.test\.tsx?$/.test(e.name) ? [path] : [];
  });
}

describe("reads of profiles", () => {
  it("never select a colleague's email", () => {
    const files = [join(ROOT, "src"), join(ROOT, "supabase/functions")].flatMap(sources);
    expect(files.length).toBeGreaterThan(500);
    const readers = files.filter((f) => /(?<!_)profiles/.test(readFileSync(f, "utf8")));
    expect(readers.map((f) => relative(ROOT, f))).toContain("src/core/people.ts");
    expect(readers.flatMap((f) => emailReads(readFileSync(f, "utf8"), relative(ROOT, f)))).toEqual(
      [],
    );
  });

  it.each([
    [`db.from("profiles").select("id, email").eq("id", x)`],
    [`db.from("profiles").select("*")`],
    [`db.from("profiles").select()`],
    [`db.from("profiles").select(columns)`],
    [`const C = "id, email"; db.from("profiles").select(C)`],
    [`db.from("profiles").select("id").eq("email", x)`],
    [
      `db.from("memberships").select("id, person:profiles!memberships_user_id_fkey(full_name, email)")`,
    ],
    [`db.from("memberships").select("id, profiles(*)")`],
    [
      "const N = `p:profiles!fk(full_name, email)`; db.from('shifts').select(`id, m:memberships(${N})`)",
    ],
    [`fetch(base + "/rest/v1/profiles?select=id,email")`],
  ])("catches %s", (source) => {
    expect(emailReads(source)).not.toEqual([]);
  });

  it.each([
    [`db.from("profiles").select("id, full_name, preferred_name").in("id", ids)`],
    [`db.from("suppliers").select("id, email")`],
    [`db.from("staff_profiles").select("*")`],
    [`db.from("memberships").select("id, staff_profiles(*), profiles!fk(full_name)")`],
    [`db.from("profiles").update({ preferred_name: x }).eq("id", me)`],
  ])("allows %s", (source) => {
    expect(emailReads(source)).toEqual([]);
  });
});

it("uses the same words as the database for somebody with no name", () => {
  const sql = readFileSync(
    join(ROOT, "supabase/migrations/20261224010010_names_never_addresses.sql"),
    "utf8",
  );
  expect(sql).toContain(`'${messages.common.unnamedColleague}'`);
});
