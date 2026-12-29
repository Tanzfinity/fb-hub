import { describe, expect, it } from "vitest";
import { unionsFromForm } from "./form";

const form = (prefix: string, rows: Record<string, string>[]) => {
  const fd = new FormData();
  for (const r of rows) for (const [k, v] of Object.entries(r)) fd.append(`${prefix}_${k}`, v);
  return fd;
};
const blank = { name: "", covers: " ", email: "", phone: "", address: "" };

describe("unionsFromForm", () => {
  it("keeps typed rows in order and drops empty ones", () => {
    const rows = [
      { name: " Example Union ", covers: "Kitchen", email: "a@b.example", phone: "1", address: "" },
      blank,
      { ...blank, name: "Second" },
    ];
    expect(unionsFromForm(form("union", rows), "union")).toEqual([
      { name: "Example Union", covers: "Kitchen", email: "a@b.example", phone: "1", address: "" },
      { name: "Second", covers: "", email: "", phone: "", address: "" },
    ]);
  });
  it("keeps a row whose name was forgotten, so the database can ask for it", () => {
    expect(unionsFromForm(form("access", [{ ...blank, email: "a@b.example" }]), "access")).toEqual([
      { name: "", email: "a@b.example", phone: "", address: "" },
    ]);
  });
  it("no rows: no unions", () => expect(unionsFromForm(new FormData(), "union")).toEqual([]));
});
