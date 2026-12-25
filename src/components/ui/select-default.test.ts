import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { followDefault } from "./select-default";

/** As much of a browser's list as this needs: `selected` is one of the list, not of each option. */
function list(values: string[], shown: string, saved: string | null) {
  const el = {
    options: [] as { value: string; disabled: boolean; defaultSelected: boolean }[],
    selectedIndex: values.indexOf(shown),
  };
  el.options = values.map((value) => ({
    value,
    disabled: false,
    // Changing the saved option also moves what is shown, as in a browser.
    set defaultSelected(on: boolean) {
      this.on = on;
      if (on) el.selectedIndex = values.indexOf(value);
    },
    get defaultSelected() {
      return this.on;
    },
    on: value === saved,
  }));
  return el;
}
const shown = (l: ReturnType<typeof list>) => l.options[l.selectedIndex]?.value;
const saved = (l: ReturnType<typeof list>) =>
  l.options.filter((o) => o.defaultSelected).map((o) => o.value);

describe("followDefault: a list shows what was saved, not how the page started", () => {
  it("shows the new saved value after the form went back to the old one", () => {
    const l = list(["a", "b", "c"], "a", "a");
    followDefault(l, "b");
    expect(shown(l)).toBe("b");
    // The next reset of the form lands there too.
    expect(saved(l)).toEqual(["b"]);
  });

  it("keeps a choice made while the save was on its way", () => {
    const l = list(["a", "b", "c"], "c", "a");
    followDefault(l, "b");
    expect(shown(l)).toBe("c");
    expect(saved(l)).toEqual(["b"]);
  });

  it("changes nothing when the saved value is the same", () => {
    const l = list(["a", "b"], "b", "a");
    followDefault(l, "a");
    expect(shown(l)).toBe("b");
  });

  it("shows the saved value once its option has arrived", () => {
    const l = list(["", "b", "c"], "", null);
    followDefault(l, "c");
    expect(shown(l)).toBe("c");
  });

  it("falls back to the first option, as a new page would, when the value is not in the list", () => {
    const l = list(["", "b"], "b", "b");
    followDefault(l, "gone");
    expect(shown(l)).toBe("");
  });
});

describe("every list with a saved value uses Select", () => {
  it("no bare <select defaultValue>: only Select follows what was saved", () => {
    const bare = readdirSync("src", { recursive: true, encoding: "utf8" })
      .filter((f) => f.endsWith(".tsx") && !f.includes(".test."))
      .filter((f) =>
        [...readFileSync(join("src", f), "utf8").matchAll(/<select\b(?:[^<>]|=>)*>/g)].some(
          // One keyed by its value is built anew when the value changes.
          (m) => /\sdefaultValue=/.test(m[0]) && !/\skey=/.test(m[0]),
        ),
      );
    expect(bare).toEqual([]);
    expect(readFileSync("src/components/ui/select.tsx", "utf8")).toMatch(/followDefault\(/);
  });
});
