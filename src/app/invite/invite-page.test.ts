import { readFileSync } from "node:fs";
import { expect, it } from "vitest";

it("never puts the invited person's email in an address", () => {
  const page = readFileSync("src/app/invite/[token]/page.tsx", "utf8");
  expect(page).toContain("/sign-up?next=");
  expect(page).not.toMatch(/[?&]email=/);
});
