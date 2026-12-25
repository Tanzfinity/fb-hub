import { renderToStaticMarkup } from "react-dom/server";
import { createTranslator } from "next-intl";
import { describe, expect, it, vi } from "vitest";
import { company } from "@/legal/company";
import messages from "@/messages/en-GB.json";

vi.mock("next-intl/server", () => ({
  getTranslations: async (namespace: string) =>
    createTranslator({ locale: "en-GB", messages, namespace: namespace as "legal" }),
}));
const { CompanyDetails } = await import("./company-details");

const none: typeof company = {
  ...company,
  legalName: null,
  registeredOffice: null,
  companyNumber: null,
  email: null,
  telephone: null,
};
const draw = async (details: typeof company) =>
  renderToStaticMarkup(await CompanyDetails({ details }));

describe("CompanyDetails", () => {
  it("shows only the product name while there is no registered company", async () => {
    expect(await draw(none)).toBe("<div><p>Taventra Hub</p></div>");
    // a number or office on its own must not suggest a company
    expect(await draw({ ...none, companyNumber: "TEST-1", registeredOffice: "1 Test St" })).toBe(
      "<div><p>Taventra Hub</p></div>",
    );
  });

  it("shows each detail once it is filled in", async () => {
    const all = {
      ...none,
      legalName: "Test LTD",
      registeredOffice: "1 Test St",
      companyNumber: "TEST-1",
      email: "a@example.com",
      telephone: "000",
    };
    expect(await draw(all)).toBe(
      "<div><p>Taventra Hub is provided by Test LTD, a company registered in England and Wales. " +
        "Company number: TEST-1. Registered office: 1 Test St.</p>" +
        "<p>Email: a@example.com · Telephone: 000</p></div>",
    );
    expect(await draw({ ...none, telephone: "000" })).toContain("<p>Telephone: 000</p>");
    expect(await draw({ ...none, email: "a@example.com" })).toContain(
      "<p>Email: a@example.com</p>",
    );
  });
});
