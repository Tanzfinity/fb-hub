import { describe, expect, it } from "vitest";
import { requestedPath, workspacePathOr } from "./requested-path";

const BASE = "/app/oakmere";

describe("requestedPath", () => {
  it("keeps the path and query, without Next.js's marker", () => {
    expect(requestedPath({ pathname: `${BASE}/spa/diary`, search: "?day=2026-12-22" })).toBe(
      `${BASE}/spa/diary?day=2026-12-22`,
    );
    expect(requestedPath({ pathname: `${BASE}/rota`, search: "?_rsc=1a2b" })).toBe(`${BASE}/rota`);
    expect(requestedPath({ pathname: `${BASE}/rota`, search: "?week=1&_rsc=x" })).toBe(
      `${BASE}/rota?week=1`,
    );
  });
});

describe("workspacePathOr", () => {
  it.each([BASE, `${BASE}?dept=1`, `${BASE}/tasks/7`, `${BASE}/spa/diary?day=2026-12-22`])(
    "keeps %s",
    (p) => expect(workspacePathOr(p, BASE)).toBe(p),
  );
  it.each([
    null,
    undefined,
    "",
    "//evil.com",
    "///evil.com",
    "/\\evil.com",
    "\\\\evil.com",
    "/\t/evil.com",
    "https://evil.com/app/oakmere",
    "javascript:alert(1)",
    `${BASE}\\@evil.com`,
    `//evil.com${BASE}/tasks`,
    `${BASE}/../../account/security`,
    `${BASE}/%2e%2e/%2e%2e/account`,
    "/app/another-business/tasks",
    `${BASE}-two/tasks`,
    "/account/security",
    `${BASE}/${"x".repeat(600)}`,
  ])("falls back to the workspace home for %j", (p) => expect(workspacePathOr(p, BASE)).toBe(BASE));
});
