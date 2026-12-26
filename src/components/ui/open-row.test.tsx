import { NextIntlClientProvider } from "next-intl";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import messages from "@/messages/en-GB.json";
import { ActionRow, FactRows, OpenRow } from "./open-row";

const rows = (phoneFit?: boolean) =>
  renderToStaticMarkup(
    <NextIntlClientProvider locale="en-GB" messages={messages}>
      <OpenRow phoneFit={phoneFit} title="November 2026" meta="All accounts" word="Adds up" alert>
        inside
      </OpenRow>
      <ActionRow phoneFit={phoneFit} title="Sales" meta="Left out" word="£1.00">
        button
      </ActionRow>
      <FactRows phoneFit={phoneFit} facts={[{ label: "Each month", value: "£1,234.50" }]} />
    </NextIntlClientProvider>,
  );

describe("rows on a phone", () => {
  it("only wrap where a page asks for it, so that other pages keep their look", () => {
    expect(rows()).not.toMatch(/flex-wrap|basis-40|max-w-\[70%\]/);
    const fit = rows(true);
    expect(fit.match(/flex-wrap gap-y/g)).toHaveLength(2);
    expect(fit.match(/basis-40/g)).toHaveLength(2);
    expect(fit).not.toMatch(/<dt class="shrink-0"/);
  });

  it("keep an amount in one piece and let every other fact break anywhere", () => {
    const fact = (value: React.ReactNode) =>
      renderToStaticMarkup(<FactRows phoneFit facts={[{ label: "Fact", value }]} />);
    for (const amount of ["£1,234.50", "−£12", "-£1,000,000.00"])
      expect(fact(amount)).toMatch(/<dd class="[^"]*whitespace-nowrap/);
    for (const long of [
      "a.very.long.address.of.a.guest@example.test",
      "accounts-of-the-whole-business-november-2026-final-version.csv",
      "£5 off",
      <a key="a" href="/x">
        £5
      </a>,
    ]) {
      expect(fact(long)).not.toMatch(/whitespace-nowrap|min-w-min/);
      expect(fact(long)).toMatch(/<dd class="[^"]*wrap-anywhere/);
    }
  });
});
