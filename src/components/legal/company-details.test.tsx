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

const none = { ...company, companyNumber: null, email: null, telephone: null };
const draw = async (details: typeof company) =>
  renderToStaticMarkup(await CompanyDetails({ details }));

const known =
  "<p>Taventra Hub is provided by Tanzfinity LTD, a company registered in England and Wales. ";
const office = "Registered office: Inglewood, Llanwddyn, SY10 0LX, United Kingdom.</p>";

describe("CompanyDetails", () => {
  it("leaves out every detail that is not known yet, with no empty line", async () => {
    expect(await draw(none)).toBe(`<div>${known}${office}</div>`);
  });

  it("shows each detail once it is filled in", async () => {
    const all = { ...none, companyNumber: "TEST-1", email: "a@example.com", telephone: "000" };
    expect(await draw(all)).toBe(
      `<div>${known}Company number: TEST-1. ${office}<p>Email: a@example.com · Telephone: 000</p></div>`,
    );
    expect(await draw({ ...none, telephone: "000" })).toContain("<p>Telephone: 000</p>");
    expect(await draw({ ...none, email: "a@example.com" })).toContain(
      "<p>Email: a@example.com</p>",
    );
  });
});
