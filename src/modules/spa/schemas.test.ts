import { describe, expect, it } from "vitest";
import {
  bookSchema,
  consultDecideSchema,
  consultationsSchema,
  questionsFromText,
  treatmentSchema,
} from "./schemas";

const book = {
  locationId: "00000000-0000-4000-8000-000000000001",
  treatmentId: "00000000-0000-4000-8000-000000000002",
  therapistId: "00000000-0000-4000-8000-000000000003",
  roomId: "00000000-0000-4000-8000-000000000004",
  date: "2030-06-03",
  start: "10:00",
  guestName: "Guest",
  stayRef: "",
};

describe("bookSchema", () => {
  it("takes a guest name of 1–80 characters and a stay reference of up to 20", () => {
    expect(bookSchema.safeParse(book).success).toBe(true);
    expect(bookSchema.safeParse({ ...book, guestName: " " }).success).toBe(false);
    expect(bookSchema.safeParse({ ...book, guestName: "x".repeat(81) }).success).toBe(false);
    expect(bookSchema.safeParse({ ...book, stayRef: "x".repeat(20) }).success).toBe(true);
    expect(bookSchema.safeParse({ ...book, stayRef: "x".repeat(21) }).success).toBe(false);
  });

  it("needs a real date and a 24-hour time", () => {
    expect(bookSchema.safeParse({ ...book, date: "2030-02-30" }).success).toBe(false);
    expect(bookSchema.safeParse({ ...book, start: "24:00" }).success).toBe(false);
  });
});

describe("treatmentSchema", () => {
  it("takes 5–480 minutes", () => {
    const t = { name: "Facial", minutes: "60", needsConsultation: "on", code: "" };
    expect(treatmentSchema.safeParse(t).success).toBe(true);
    expect(treatmentSchema.safeParse({ ...t, minutes: "4" }).success).toBe(false);
    expect(treatmentSchema.safeParse({ ...t, minutes: "481" }).success).toBe(false);
  });
});

describe("consultDecideSchema", () => {
  it("takes one of the three decisions and a note of up to 1,000 characters", () => {
    for (const decision of ["go_ahead", "go_ahead_with_changes", "do_not_treat"])
      expect(consultDecideSchema.safeParse({ decision, note: "" }).success).toBe(true);
    expect(consultDecideSchema.safeParse({ decision: "safe", note: "" }).success).toBe(false);
    expect(
      consultDecideSchema.safeParse({ decision: "go_ahead", note: "x".repeat(1001) }).success,
    ).toBe(false);
  });
});

describe("consultationsSchema", () => {
  it("keeps answers for 1–120 months", () => {
    const c = { enabled: "1", retentionMonths: "24", dpiaSignedOff: "on" };
    expect(consultationsSchema.safeParse(c).success).toBe(true);
    expect(consultationsSchema.safeParse({ ...c, retentionMonths: "0" }).success).toBe(false);
    expect(consultationsSchema.safeParse({ ...c, retentionMonths: "121" }).success).toBe(false);
  });
});

describe("questionsFromText", () => {
  it("makes one question per line; a trailing '?' line ending with (yes/no) is a yes/no question", () => {
    expect(questionsFromText("Are you pregnant? (yes/no)\n\n Any allergies? ")).toEqual([
      { id: "q1", text: "Are you pregnant?", type: "yes_no" },
      { id: "q2", text: "Any allergies?", type: "text" },
    ]);
  });
});
