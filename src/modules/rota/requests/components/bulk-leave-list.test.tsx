import { renderToStaticMarkup } from "react-dom/server";
import { NextIntlClientProvider } from "next-intl";
import { describe, expect, it, vi } from "vitest";
import messages from "@/messages/en-GB.json";
import { BulkLeaveList } from "./bulk-leave-list";

vi.mock("../actions", () => ({ approveLeaveRequests: vi.fn() }));

const rows = [
  { id: "11111111-1111-4111-8111-111111111111", name: "Sam Jones", body: <p>Holiday</p> },
  { id: "22222222-2222-4222-8222-222222222222", name: "Ana Pop", body: <p>Sick</p> },
];

const html = () =>
  renderToStaticMarkup(
    <NextIntlClientProvider locale="en-GB" messages={messages} timeZone="Europe/London">
      <BulkLeaveList orgSlug="demo" me="Alex Manager" rows={rows} />
    </NextIntlClientProvider>,
  );

describe("BulkLeaveList", () => {
  it("gives every request its own labelled tick box, unticked to start", () => {
    const out = html();
    expect(out).toContain("Select Sam Jones&#x27;s request");
    expect(out).toContain("Select Ana Pop&#x27;s request");
    expect(out.match(/type="checkbox"/g)).toHaveLength(3); // two rows + select all
    expect(out).not.toContain("checked");
  });

  it("shows Select all and a disabled Approve selected (0) until something is ticked", () => {
    const out = html();
    expect(out).toContain("Select all");
    expect(out).toMatch(/<button[^>]*disabled=""[^>]*>[\s\S]*?Approve selected \(0\)/);
  });

  it("keeps each request's own content", () => {
    expect(html()).toContain("<p>Holiday</p>");
  });
});
