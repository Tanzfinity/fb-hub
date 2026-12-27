import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { Card } from "./card";
import { ListRow, ListRows } from "./list-row";
import { TintBox } from "./tint-box";

describe("a raised box", () => {
  it.each(["peach", "mauve", "cream"] as const)("says its tone: %s", (tone) => {
    expect(
      renderToStaticMarkup(
        <TintBox title="Checks" tone={tone}>
          x
        </TintBox>,
      ),
    ).toContain(`data-raised="${tone}"`);
  });

  it("is raised unless it says not to be, and is otherwise the same box", () => {
    const html = (raised?: boolean) =>
      renderToStaticMarkup(
        <TintBox title="Checks" tone="peach" count={3} raised={raised}>
          x
        </TintBox>,
      );
    expect(html(false)).not.toContain("raised");
    expect(html()).toBe(html(true));
    expect(html().replace(' data-raised="peach"', "")).toBe(html(false));
  });

  it("a list box can be raised too", () => {
    const list = (
      <ListRows title="Needs you" tone="cream">
        <ListRow title="One" />
      </ListRows>
    );
    expect(renderToStaticMarkup(list)).toContain('data-raised="cream"');
  });

  it("a list without a name and a card are raised plainly", () => {
    const list = (
      <ListRows label="People">
        <ListRow title="One" />
      </ListRows>
    );
    expect(renderToStaticMarkup(list).match(/data-raised="plain"/g)).toHaveLength(1);
    expect(renderToStaticMarkup(<Card>x</Card>)).toContain('data-raised="plain"');
    expect(renderToStaticMarkup(<Card raised={false}>x</Card>)).not.toContain("raised");
  });
});
