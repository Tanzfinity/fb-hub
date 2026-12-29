import { renderToStaticMarkup } from "react-dom/server";
import { expect, it } from "vitest";
import { PhoneCard } from "./phone-card";

it("puts the drawing under the title, so a longer title (two shifts, larger text) is never covered", () => {
  const html = renderToStaticMarkup(
    <PhoneCard name="shift" tone="mauve" art="card-clock" title="07:00 and 18:00" />,
  );
  // Placed inside the space after the title, not at a fixed height on the card.
  expect(html).toMatch(/<\/h3><span class="relative [^"]*"><span aria-hidden/);
});

it("makes room for a number of two digits or more, so the drawing never covers it", () => {
  const card = (number: number) =>
    renderToStaticMarkup(
      <PhoneCard name="needs" tone="mauve" art="card-todo" title="Needs you" number={number} />,
    );
  expect(card(9)).toContain("text-[2.75rem]");
  for (const n of [10, 97, 120]) {
    expect(card(n)).toContain("text-[2rem]");
    expect(card(n)).toContain("w-[50px]");
  }
});
