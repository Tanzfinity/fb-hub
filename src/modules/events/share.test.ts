import { createTranslator } from "next-intl";
import { describe, expect, it } from "vitest";
import messages from "@/messages/en-GB.json";
import { sheetMailText, sheetMailto as mailto, type SheetMailtoInput } from "./share";

const text = sheetMailText(
  createTranslator({ locale: "en-GB", messages, namespace: "events.share.mail" }),
);
const sheetMailto = (input: SheetMailtoInput) => mailto(input, text);

const base = {
  title: "Smith wedding",
  startsAt: "2026-12-19T13:30:00Z",
  endsAt: "2026-12-19T22:00:00Z",
  room: "Orangery",
  guests: 80,
  version: 2,
  url: "https://app.example.test/app/oakmere/events/abc/sheet",
};
const parts = (href: string) => {
  const [, query] = href.split("?");
  const p = new URLSearchParams(query);
  return { subject: p.get("subject") ?? "", body: p.get("body") ?? "" };
};

describe("sheetMailto", () => {
  it("has no recipient", () => {
    expect(sheetMailto(base).startsWith("mailto:?subject=")).toBe(true);
  });
  it("puts title, London date and version in the subject", () => {
    expect(parts(sheetMailto(base)).subject).toBe(
      "Function sheet: Smith wedding, 19/12/2026, version 2",
    );
  });
  it("uses London time in summer (BST) and 24-hour clocks", () => {
    const { body } = parts(
      sheetMailto({ ...base, startsAt: "2026-07-01T22:30:00Z", endsAt: "2026-07-02T01:00:00Z" }),
    );
    expect(body).toContain("01/07/2026 23:30");
    expect(body).toContain("02/07/2026 02:00");
  });
  it("body has the link, room, guests and the closing line", () => {
    const { body } = parts(sheetMailto(base));
    expect(body).toContain(base.url);
    expect(body).toContain("Orangery");
    expect(body).toContain("80");
    expect(body.trimEnd().endsWith("Attach the PDF from Taventra Hub if needed.")).toBe(true);
  });
  it("omits the room line when there is no room", () => {
    expect(parts(sheetMailto({ ...base, room: null })).body).not.toContain("Room");
  });
  it("encodes ampersands and newlines in the title", () => {
    const href = sheetMailto({ ...base, title: "Fish & chips\nsupper" });
    expect(href).not.toContain("\n");
    expect(href).toContain("Fish%20%26%20chips%20supper");
    expect(parts(href).subject).toBe("Function sheet: Fish & chips supper, 19/12/2026, version 2");
  });
  it("stays under 1,800 characters with a 120-character title", () => {
    expect(sheetMailto({ ...base, title: "A".repeat(120) }).length).toBeLessThan(1800);
    expect(sheetMailto({ ...base, title: "&".repeat(120) }).length).toBeLessThan(1800);
  });
  it("carries no money, dietary or extra-answer wording", () => {
    const { body } = parts(sheetMailto(base));
    expect(body).not.toMatch(/£|dietary|allerg|price/i);
  });
  it("no message the note is built from mentions money, dietary needs or allergens", () => {
    for (const [key, value] of Object.entries(messages.events.share.mail)) {
      expect(value, key).not.toMatch(/£|dietary|diet|allerg|price|cost|deposit|answer/i);
    }
  });
  it("takes only the listed details, so nothing else can reach the note", () => {
    const allowed = ["title", "startsAt", "endsAt", "room", "guests", "version", "url"];
    const withExtras = { ...base, dietary: "Nut allergy", quoted: "£1,250" } as SheetMailtoInput;
    const { subject, body } = parts(sheetMailto(withExtras));
    expect(`${subject}\n${body}`).not.toMatch(/Nut allergy|£1,250/);
    expect(Object.keys(base).sort()).toEqual([...allowed].sort());
  });
});
