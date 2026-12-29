import { describe, expect, it } from "vitest";
import {
  applicationErrors,
  applyErrorFrom,
  applySchema,
  fileProblem,
  tokenSchema,
} from "./page-text";

const good = {
  name: "Sam Okoro",
  email: "sam@example.test",
  phone: "",
  rightToWork: "yes" as const,
  startOn: "",
  source: "job_page" as const,
  sourceName: "",
  keep: false,
  answers: ["Two years"],
};
const today = "2026-12-29";

describe("the application form", () => {
  it("asks for a name, a way to answer, the right to work and where they heard", () => {
    expect(applicationErrors(good, today)).toEqual([]);
    expect(applicationErrors({ ...good, email: "", phone: "01632 960111" }, today)).toEqual([]);
    expect(applicationErrors({ ...good, email: "", phone: "" }, today)).toEqual(["email"]);
    expect(
      applicationErrors(
        { ...good, name: " ", rightToWork: "", source: "", phone: "call me" },
        today,
      ),
    ).toEqual(["name", "phone", "rightToWork", "source"]);
    expect(applicationErrors({ ...good, startOn: "2026-12-28" }, today)).toEqual(["startOn"]);
    expect(applicationErrors({ ...good, startOn: "2028-01-01" }, today)).toEqual(["startOn"]);
  });
  it("answers no to the right to work are sent like any other: nobody is filtered out", () => {
    expect(applicationErrors({ ...good, rightToWork: "no" }, today)).toEqual([]);
  });
  it("sends nothing without its form check or with an address that is not a page", () => {
    const sent = {
      ...good,
      slug: "oakmere",
      vacancy: "7c9e6679-7425-40de-944b-e07fc1f90ae7",
      questions: ["What similar work have you done?"],
      months: 7,
      file: false,
      challenge: "v1.1.a",
      signature: "b",
      solution: "12",
    };
    expect(applySchema.safeParse(sent).success).toBe(true);
    expect(applySchema.safeParse({ ...sent, solution: "" }).success).toBe(false);
    expect(applySchema.safeParse({ ...sent, slug: "../admin" }).success).toBe(false);
  });
});

it("a file is a PDF up to 5 MB", () => {
  const f = { name: "cv.pdf", size: 1000, type: "application/pdf" };
  expect(fileProblem(f)).toBeNull();
  expect(fileProblem({ ...f, size: 5_242_881 })).toBe("size");
  expect(fileProblem({ ...f, name: "cv.pdf.exe", type: "" })).toBe("type");
  expect(fileProblem({ ...f, type: "text/html" })).toBe("type");
});

it("a private link is 43 letters, and codes have words", () => {
  expect(tokenSchema.safeParse("a".repeat(43)).success).toBe(true);
  for (const wrong of ["", "a".repeat(42), "a".repeat(44), "../".repeat(14) + "a"])
    expect(tokenSchema.safeParse(wrong).success).toBe(false);
  expect(applyErrorFrom({ code: "22023", message: "The form check has expired" })).toBe("check");
  expect(applyErrorFrom({ code: "JB404" })).toBe("closed");
  expect(applyErrorFrom({ code: "XX000" })).toBe("generic");
});
