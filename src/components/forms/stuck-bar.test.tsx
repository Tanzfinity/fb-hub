import { renderToStaticMarkup } from "react-dom/server";
import { NextIntlClientProvider } from "next-intl";
import { expect, it } from "vitest";
import messages from "@/messages/en-GB.json";
import { StuckMessage } from "./stuck-bar";

const html = (stuck: "updated" | "signedOut" | "otherPerson") =>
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

it("somebody else signed in: says whose page it is not, and doesn't send them to sign in", () => {
  expect(html("otherPerson")).toContain("Somebody else is signed in on this device now.");
  expect(html("otherPerson")).toMatch(/<button[^>]*>Load the page again<\/button>/);
  expect(html("otherPerson")).not.toContain("/sign-in");
});
