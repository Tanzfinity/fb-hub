import type { Union } from "./types";

/** The union rows of the form. A row with nothing typed in it is left out; `covers` only for recognised unions. */
export function unionsFromForm(fd: FormData, prefix: "union" | "access"): Union[] {
  const all = (k: string) => fd.getAll(`${prefix}_${k}`).map((v) => String(v).trim());
  const [names, covers, emails, phones, addresses] = [
    "name",
    "covers",
    "email",
    "phone",
    "address",
  ].map(all);
  return names
    .map((name, i) => ({
      name,
      ...(prefix === "union" ? { covers: covers[i] ?? "" } : {}),
      email: emails[i] ?? "",
      phone: phones[i] ?? "",
      address: addresses[i] ?? "",
    }))
    .filter((u) => Object.values(u).some(Boolean));
}
