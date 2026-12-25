import { describe, expect, it, vi } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { NextIntlClientProvider } from "next-intl";
import messages from "@/messages/en-GB.json";
import { ForbiddenError } from "@/core/permissions";
import { unstable_isUnrecognizedActionError } from "next/navigation";
import { UnrecognizedActionError } from "next/dist/client/components/unrecognized-action-error";
import { retryFor } from "@/components/site/error-message";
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

  it("loads the page again when the tab is older than the site, and only then", () => {
    const reset = vi.fn();
    const reload = vi.fn();
    // What Next.js throws when the server no longer has the action a form posts to.
    const old = new UnrecognizedActionError("Server Action was not found on the server.");
    expect(unstable_isUnrecognizedActionError(old)).toBe(true);
    retryFor(old, reset, reload)();
    expect([reset.mock.calls.length, reload.mock.calls.length]).toEqual([0, 1]);
    retryFor(new Error("Server Action was not found on the server."), reset, reload)();
    expect([reset.mock.calls.length, reload.mock.calls.length]).toEqual([1, 1]);
  });
});
