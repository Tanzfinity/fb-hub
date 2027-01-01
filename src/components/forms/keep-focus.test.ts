import { describe, expect, it } from "vitest";
import { stillThere } from "./keep-focus";

const part = (name: string, isConnected: boolean) => ({ name, isConnected });

describe("stillThere", () => {
  const body = part("body", true);

  it("is the closest part that is left when the row with the button is gone", () => {
    const around = [
      part("form", false),
      part("row", false),
      part("list", true),
      part("main", true),
    ];
    expect(stillThere([...around, body], body)?.name).toBe("list");
  });

  it("is nothing when only the page itself is left", () => {
    expect(stillThere([part("form", false), body], body)).toBeNull();
  });
});
