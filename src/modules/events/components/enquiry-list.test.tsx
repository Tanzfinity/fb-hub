import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import messages from "@/messages/en-GB.json";
import type { Enquiry } from "../enquiries";
import { EnquiryList } from "./enquiry-list";

vi.mock("next-intl/server", async () => {
  const { createTranslator } = await import("next-intl");
  return {
    getTranslations: async (ns: string) =>
      createTranslator({ locale: "en-GB", messages, namespace: ns as never }),
  };
});
vi.mock("../actions", () => ({ answerEnquiry: vi.fn() }));

const enquiry: Enquiry = {
  id: "e1",
  location_id: "l1",
  ref: "EN-1",
  status: "new",
  event_type: "wedding",
  wanted_on: "2027-03-05",
  date_flexible: false,
  start_time: null,
  guests: 80,
  name: "Jo Marlow",
  email: "jamie.marlow@guests.oakmere-demo.test",
  phone: "020 7946 0958",
  company: null,
  message: null,
  event_id: null,
  answered_at: null,
  created_at: "2026-12-26T09:00:00Z",
};

describe("the contact details of an enquiry", () => {
  it("are a name and a fact in one line that wraps on a phone, and the same grid from 768 px up", async () => {
    const html = renderToStaticMarkup(
      await EnquiryList({
        orgSlug: "o",
        enquiries: [enquiry],
        rooms: null,
        manages: false,
        now: Date.parse("2026-12-26T10:00:00Z"),
        today: "2026-12-26",
      }),
    );
    const list = html.match(/<dl[^]*<\/dl>/)![0];
    expect(list).toMatch(/^<dl class="[^"]*md:grid md:grid-cols-\[auto_minmax\(0,1fr\)\]/);
    expect(list.match(/<div class="flex flex-wrap[^"]*md:contents"><dt/g)).toHaveLength(4);
    expect(list).toContain(enquiry.email);
  });
});
