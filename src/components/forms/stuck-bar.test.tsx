import { renderToStaticMarkup } from "react-dom/server";
import { NextIntlClientProvider } from "next-intl";
import { expect, it } from "vitest";
import messages from "@/messages/en-GB.json";
import { OtherPersonLock, StuckMessage } from "./stuck-bar";

const html = (stuck: "updated" | "signedOut") =>
  renderToStaticMarkup(
    <NextIntlClientProvider locale="en-GB" messages={messages} timeZone="Europe/London">
      <StuckMessage stuck={stuck} onClose={() => {}} />
    </NextIntlClientProvider>,
  );

it("after a release: says to copy what was typed, with a button to load the page again", () => {
  expect(html("updated")).toContain(
    "Taventra Hub was updated. Copy what you typed, then load the page again.",
  );
  expect(html("updated")).toMatch(/<button[^>]*>Load the page again<\/button>/);
});

it("signed out: the sign-in page opens beside this one, so what was typed stays", () => {
  expect(html("signedOut")).toMatch(/<a[^>]*href="\/sign-in"[^>]*target="_blank"/);
});

it("somebody else signed in: covers the page, with no way to close it and go on", () => {
  const lock = renderToStaticMarkup(
    <NextIntlClientProvider locale="en-GB" messages={messages} timeZone="Europe/London">
      <OtherPersonLock />
    </NextIntlClientProvider>,
  );
  expect(lock).toMatch(/^<dialog/);
  expect(lock).toContain("Somebody else is signed in on this device now.");
  expect(lock.match(/<button/g)).toHaveLength(1);
  expect(lock).toMatch(/<button[^>]*>Load the page again<\/button>/);
  expect(lock).not.toContain("/sign-in");
});
