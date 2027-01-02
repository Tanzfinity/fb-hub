// The sign-in page says why somebody who came back from Xero has to sign in.
import { renderToStaticMarkup } from "react-dom/server";
import { NextIntlClientProvider } from "next-intl";
import { describe, expect, it, vi } from "vitest";
import messages from "@/messages/en-GB.json";

vi.mock("../browser-auth", () => ({ signIn: vi.fn() }));
const Page = (await import("./page")).default;
const draw = async (query: Record<string, string>) =>
  renderToStaticMarkup(
    <NextIntlClientProvider locale="en-GB" messages={messages}>
      {await Page({ params: Promise.resolve({}), searchParams: Promise.resolve(query) } as never)}
    </NextIntlClientProvider>,
  );

describe("the sign-in page", () => {
  it("says what it knows, and nothing for another code", async () => {
    const plain = await draw({});
    expect(await draw({ notice: "accounts_session" })).toContain("Nothing was connected");
    expect(plain).not.toContain("Nothing was connected");
    expect(await draw({ notice: "<b>x</b>" })).toBe(plain);
  });
});
