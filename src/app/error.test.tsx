import { describe, expect, it } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { NextIntlClientProvider } from "next-intl";
import messages from "@/messages/en-GB.json";
import { ForbiddenError } from "@/core/permissions";
import ErrorPage from "./error";

const html = (error: Error & { digest?: string }) =>
  renderToStaticMarkup(
    <NextIntlClientProvider locale="en-GB" messages={messages} timeZone="Europe/London">
      <ErrorPage error={error} reset={() => {}} />
    </NextIntlClientProvider>,
  );

describe("the error page", () => {
  it("says a refusal is a refusal, with a way home instead of Try again", () => {
    // The browser gets a plain error with only the digest left.
    const seen = Object.assign(new Error("hidden"), {
      digest: new ForbiddenError("spa.manage").digest,
    });
    expect(html(seen)).toContain("have access to this page");
    expect(html(seen)).toContain('href="/app"');
    expect(html(seen)).not.toContain(messages.errors.retry);
  });

  it("keeps Try again for a real fault", () => {
    const seen = Object.assign(new Error("hidden"), { digest: "123" });
    expect(html(seen)).toContain(messages.errors.errorTitle);
    expect(html(seen)).toContain(messages.errors.retry);
  });
});
