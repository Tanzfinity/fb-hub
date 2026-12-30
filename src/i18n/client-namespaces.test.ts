import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import messages from "@/messages/en-GB.json";
import { CLIENT_NAMESPACES, pickClientMessages } from "./client-namespaces";

function sourceFiles(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) return sourceFiles(path);
    return /\.(ts|tsx)$/.test(name) && !/\.test\.tsx?$/.test(name) ? [path] : [];
  });
}

/** Sent by a layout of the Console itself (src/app/admin/demos/layout.tsx), not to every visitor. */
const CONSOLE_ONLY = ["platformAdmin"];

describe("client message sections", () => {
  const used = new Set<string>();
  for (const file of sourceFiles(join(process.cwd(), "src"))) {
    const text = readFileSync(file, "utf8");
    expect(text, `${file}: useTranslations needs a literal namespace`).not.toMatch(
      /useTranslations\(\s*(?:`|[a-zA-Z_])/,
    );
    expect(text, `${file}: useTranslations() without a namespace`).not.toMatch(
      /useTranslations\(\s*\)/,
    );
    for (const m of text.matchAll(/useTranslations\(\s*"([^".]+)/g)) used.add(m[1]);
  }

  it("includes every section read with useTranslations", () => {
    const missing = [...used].filter((ns) => ![...CLIENT_NAMESPACES, ...CONSOLE_ONLY].includes(ns));
    expect(missing).toEqual([]);
  });

  it("only lists sections that exist", () => {
    for (const ns of CLIENT_NAMESPACES) expect(messages).toHaveProperty(ns);
  });

  it("sends less than the whole file", () => {
    const picked = JSON.stringify(pickClientMessages(messages));
    expect(picked.length).toBeLessThan(JSON.stringify(messages).length);
  });
});
