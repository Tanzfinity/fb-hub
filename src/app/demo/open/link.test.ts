import { describe, expect, it } from "vitest";
import { demoLink, secretFrom } from "./link";

const secret = "aB3_-".repeat(8) + "xyz";

describe("the personal link of a demo", () => {
  it("keeps the secret behind the #, where no server sees it", () => {
    const url = new URL(demoLink("https://hub.example", secret));
    expect(url.pathname + url.search).toBe("/demo/open");
    expect(secretFrom(url.hash)).toBe(secret);
  });

  it.each(["", "#", "#short", `#${secret}x`, `#${secret}?utm=1`, "#main", `#${"é".repeat(43)}`])(
    "takes %j for no secret",
    (hash) => expect(secretFrom(hash)).toBeNull(),
  );
});
