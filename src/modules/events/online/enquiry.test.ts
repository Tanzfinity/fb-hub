import { beforeEach, describe, expect, it, vi } from "vitest";
import type { EnquiryValues } from "./types";
import { enquiryErrors, onlineEnquirySettingsSchema } from "./schemas";

const rpc = vi.hoisted(() => vi.fn());
vi.mock("@/core/visitor/client", () => ({ visitorClient: () => ({ rpc }) }));
const { enquireAction } = await import("./actions");

const today = "2026-12-25";
const form: EnquiryValues = {
  eventType: "wedding",
  wantedOn: "2027-03-20",
  flexible: false,
  startTime: "",
  guests: "95",
  name: "Ash Pryce",
  email: "ash@example.com",
  phone: "020 7946 0001",
  company: "",
  message: "",
};
const proof = { challenge: "v1.1.a", signature: "b", solution: "1" };

describe("enquiryErrors", () => {
  it("accepts an enquiry with only the parts that are needed", () => {
    expect(enquiryErrors(form, today)).toEqual([]);
  });

  it.each([
    ["eventType", ""],
    ["wantedOn", ""],
    ["wantedOn", "2026-12-24"],
    ["wantedOn", "2031-01-01"],
    ["startTime", "25:00"],
    ["guests", "0"],
    ["guests", "2.5"],
    ["guests", "10001"],
    ["name", " "],
    ["email", "ash"],
    ["email", "josé@hotel.co.uk"],
    ["email", "jo..e@example.com"],
    ["phone", "12"],
    ["company", "x".repeat(121)],
    ["message", "x".repeat(1501)],
  ])("points at %s when it is %j", (field, value) => {
    expect(enquiryErrors({ ...form, [field]: value }, today)).toEqual([field]);
  });
});

describe("enquireAction", () => {
  beforeEach(() => rpc.mockReset());

  it("sends only the form's own fields and passes the reference on", async () => {
    rpc.mockResolvedValue({ data: { ref: "EV-ABCDE" }, error: null });
    const input = { slug: "oak-events", ...form, ...proof, status: "booked" };
    expect(await enquireAction(input)).toEqual({ ok: true, ref: "EV-ABCDE" });
    expect(rpc).toHaveBeenCalledWith("ev_public_enquire", {
      p_slug: "oak-events",
      p_payload: {
        event_type: "wedding",
        wanted_on: "2027-03-20",
        flexible: false,
        start_time: "",
        guests: 95,
        name: "Ash Pryce",
        email: "ash@example.com",
        phone: "020 7946 0001",
        company: "",
        message: "",
      },
      p_challenge: "v1.1.a",
      p_signature: "b",
      p_solution: "1",
    });
  });

  it.each([
    [{ data: { error: "EV429" }, error: null }, "busy"],
    [{ data: null, error: { code: "EV404" } }, "closed"],
    [{ data: null, error: { code: "22023", message: "The form check has expired." } }, "check"],
    [{ data: null, error: { code: "22023", message: "Give your name." } }, "invalid"],
  ])("turns %j into %s", async (answer, word) => {
    rpc.mockResolvedValue(answer);
    expect(await enquireAction({ slug: "oak-events", ...form, ...proof })).toEqual({
      ok: false,
      error: word,
    });
  });

  it("does not trouble the database with something that is not the form", async () => {
    expect(await enquireAction({ slug: "../x" })).toEqual({ ok: false, error: "invalid" });
    expect(rpc).not.toHaveBeenCalled();
  });
});

describe("onlineEnquirySettingsSchema", () => {
  const settings = {
    locationId: "11111111-1111-4111-8111-111111111111",
    enabled: "on",
    slug: "Oak-Events",
    phone: "020 7946 0001",
    privacyUrl: "https://hotel.co.uk/privacy",
    intro: "",
    dailyLimit: "30",
    retentionMonths: "12",
    accent: "#7b3f66",
    theme: "light",
  };
  it("reads the form", () => {
    expect(onlineEnquirySettingsSchema.parse(settings)).toMatchObject({
      enabled: true,
      slug: "oak-events",
      retentionMonths: 12,
      useAccent: false,
    });
  });
  it.each([
    ["privacyUrl", "http://hotel.co.uk"],
    ["retentionMonths", "2"],
    ["retentionMonths", "37"],
    ["dailyLimit", "0"],
  ])("refuses %s %s", (field, value) => {
    expect(onlineEnquirySettingsSchema.safeParse({ ...settings, [field]: value }).success).toBe(
      false,
    );
  });
});
