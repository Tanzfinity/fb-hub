import { afterEach, describe, expect, it } from "vitest";
import { ID, page, view } from "@/test/page-mocks";
import StaffPage from "./page";

const person = (n: number, fullName: string) => ({
  id: ID(n),
  user_id: ID(n + 5000),
  role_id: ID(98),
  status: "active",
  profiles: { full_name: fullName },
});
const text = (html: string) =>
  html
    .replaceAll(/<[^>]*>/g, " ")
    .replaceAll("&#x27;", "'")
    .replaceAll(/\s+/g, " ");

afterEach(() => {
  page.tables = {};
  page.perms = null;
});

describe("Team: finding a person", () => {
  it("says which property was searched, and offers the whole list to someone who may open it", async () => {
    page.tables = { memberships: [person(1, "Ava Reed")] };
    const html = await view(StaffPage, {}, { q: "zzz" });
    expect(text(html)).toContain("No one at Oakmere House matches “zzz”.");
    expect(html).toContain('href="/app/x/settings/people?q=zzz"');
  });

  it("does not offer the People list to someone who cannot open it", async () => {
    page.perms = ["staff.view"];
    const html = await view(StaffPage, {}, { q: "zzz" });
    expect(text(html)).toContain("No one at Oakmere House matches “zzz”.");
    expect(html).not.toContain("/settings/people");
  });

  it("reads every job title, past the first 1,000", async () => {
    page.tables = {
      memberships: [person(1, "Ava Reed")],
      staff_profiles: [
        ...Array.from({ length: 1000 }, (_, i) => ({
          membership_id: ID(i + 2000),
          job_title: "Porter",
        })),
        { membership_id: ID(1), job_title: "Head of Falconry" },
      ],
    };
    expect(text(await view(StaffPage, {}, { q: "falconry" }))).toContain("Head of Falconry");
  });
});
