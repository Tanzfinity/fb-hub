import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { ListRow, ListRows } from "./list-row";
import { TintBox } from "./tint-box";

describe("a raised box", () => {
  it.each(["peach", "mauve", "cream"] as const)("says its tone: %s", (tone) => {
    expect(
      renderToStaticMarkup(
        <TintBox title="Checks" tone={tone} raised>
          x
        </TintBox>,
      ),
    ).toContain(`data-raised="${tone}"`);
  });

  it("is otherwise the same box, and a plain one says nothing", () => {
    const html = (raised?: boolean) =>
      renderToStaticMarkup(
        <TintBox title="Checks" tone="peach" count={3} raised={raised}>
          x
        </TintBox>,
      );
    expect(html()).not.toContain("raised");
    expect(html(true).replace(' data-raised="peach"', "")).toBe(html());
  });

  it("a list box can be raised too", () => {
    const list = (
      <ListRows title="Needs you" tone="cream" raised>
        <ListRow title="One" />
      </ListRows>
    );
    expect(renderToStaticMarkup(list)).toContain('data-raised="cream"');
  });
});
