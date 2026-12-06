import { renderToStaticMarkup } from "react-dom/server";
import { FileText } from "lucide-react";
import { NextIntlClientProvider } from "next-intl";
import { describe, expect, it, vi } from "vitest";
import { EmptyState } from "@/components/ui/feedback";
import messages from "@/messages/en-GB.json";
import { SheetHeaderActions } from "./components/sheet-header-actions";
import { eventHref, isReader, isWriter, sheetBackHref, sheetViewState } from "./reader-view";

vi.mock("./actions", () => ({ logSheetShared: vi.fn() }));

const share = {
  orgSlug: "oakmere",
  eventId: "e1",
  version: 1,
  sheetPath: "/app/oakmere/events/e1/sheet",
  title: "Smith wedding",
  startsAt: "2026-12-19T13:30:00Z",
  endsAt: "2026-12-19T22:00:00Z",
  room: null,
  guests: 60,
  labels: {
    email: "Email sheet",
    emailHint: "email hint",
    pdf: "Print or save as PDF",
    pdfHint: "hint",
  },
};
const none = { manager: false, sheets: false, view: false, menu: false };

describe("reader access", () => {
  it("a member with no events permission is a reader and not a writer", () => {
    expect(isReader(none)).toBe(true);
    expect(isWriter(none)).toBe(false);
  });
  it("any events permission stops being a reader", () => {
    expect(isReader({ ...none, view: true })).toBe(false);
    expect(isReader({ ...none, sheets: true })).toBe(false);
    expect(isReader({ ...none, manager: true })).toBe(false);
  });
  it("a menu-only member (events.menu) is not a reader and opens the event page", () => {
    const menuOnly = { ...none, menu: true };
    expect(isReader(menuOnly)).toBe(false);
    expect(eventHref("/app/o/events", "e1", isReader(menuOnly))).toBe("/app/o/events/e1");
  });
  it("the sheet's back link takes a reader to the list (the event page would send them back)", () => {
    expect(sheetBackHref("/app/o/events", "e1", true)).toBe("/app/o/events");
    expect(sheetBackHref("/app/o/events", "e1", false)).toBe("/app/o/events/e1");
  });
  it("reader list rows link to the sheet; others to the event", () => {
    expect(eventHref("/app/o/events", "e1", true)).toBe("/app/o/events/e1/sheet");
    expect(eventHref("/app/o/events", "e1", false)).toBe("/app/o/events/e1");
  });
});

describe("reader sheet page", () => {
  it("shows a print button and no share buttons to a reader", () => {
    const html = renderToStaticMarkup(
      <SheetHeaderActions writer={false} share={share} printLabel="Print" />,
    );
    expect(html).toContain("Print");
    expect(html).not.toContain("Email sheet");
    expect(html).not.toContain("Print or save as PDF");
    expect(html).not.toContain("mailto:");
  });
  it("shows the share buttons to a writer", () => {
    const html = renderToStaticMarkup(
      <NextIntlClientProvider locale="en-GB" messages={messages} timeZone="Europe/London">
        <SheetHeaderActions writer share={share} printLabel="Print" />
      </NextIntlClientProvider>,
    );
    expect(html).toContain("Email sheet");
    expect(html).toContain("Print or save as PDF");
    expect(html).toContain(
      encodeURIComponent("Function sheet: Smith wedding, 19/12/2026, version 1"),
    );
  });
  it("shows the issued sheet when there is a snapshot, otherwise the empty state", () => {
    expect(sheetViewState({ version: 1 })).toBe("sheet");
    expect(sheetViewState(null)).toBe("empty");
    const html = renderToStaticMarkup(
      <EmptyState
        icon={FileText}
        title={messages.events.sheet.noneTitle}
        body={messages.events.sheet.notIssued}
      />,
    );
    expect(html).toContain("No function sheet yet");
    expect(html).toContain("Not issued to the team yet.");
  });
});

describe("reader list", () => {
  it("has its own title and empty state wording", () => {
    expect(messages.events.sharedWithYou.title).toBe("Function sheets shared with you");
    const html = renderToStaticMarkup(
      <EmptyState
        icon={FileText}
        title={messages.events.sharedWithYou.emptyTitle}
        body={messages.events.sharedWithYou.empty}
      />,
    );
    expect(html).toContain("Nothing shared with you yet");
  });
});
