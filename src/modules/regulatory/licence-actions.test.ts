import { describe, expect, it } from "vitest";
import {
  LICENCE_MAX_BYTES,
  checkLicenceFile,
  conditionSchema,
  licenceCopyPath,
  licenceProblem,
  licenceSchema,
} from "./licence-schemas";

const id = "0b6f1c1e-6d0e-4c3c-9b8a-7a1d2c3e4f50";

describe("licenceSchema", () => {
  it("accepts a licence with no expiry (an English personal licence)", () => {
    const r = licenceSchema.safeParse({ type: "personal", expiresOn: "" });
    expect(r.success).toBe(true);
    expect(r.success && r.data.expiresOn).toBeNull();
  });
  it("refuses a type outside the spec list", () => {
    expect(licenceSchema.safeParse({ type: "liquor" }).success).toBe(false);
  });
  it("refuses a fee date without saying whether it is a fee or a renewal", () => {
    expect(licenceSchema.safeParse({ type: "premises", nextDateOn: "2027-03-01" }).success).toBe(
      false,
    );
    expect(
      licenceSchema.safeParse({ type: "premises", nextDateOn: "2027-03-01", nextDateKind: "fee" })
        .success,
    ).toBe(true);
  });
});

describe("what is wrong with a licence, in words", () => {
  const why = (extra: Record<string, string>) => {
    const r = licenceSchema.safeParse({ type: "premises", ...extra });
    return r.success ? null : licenceProblem(r.error);
  };
  it("names the dates and the notes instead of saying something is not valid", () => {
    expect(why({ grantedOn: "20266-01-01" })).toBe("dates");
    expect(why({ expiresOn: "31/02/2027" })).toBe("dates");
    expect(why({ grantedOn: "2027-02-01", expiresOn: "2027-01-01" })).toBe("order");
    expect(why({ nextDateOn: "2027-03-01" })).toBe("nextDateKind");
    expect(why({ notes: "x".repeat(2001) })).toBe("notes");
    expect(why({ status: "gone" })).toBeNull();
    expect(why({ grantedOn: "2027-01-01", expiresOn: "2027-01-01" })).toBeNull();
  });
});

describe("conditionSchema", () => {
  it("needs the condition's words", () => {
    expect(conditionSchema.safeParse({ licenceId: id, text: "" }).success).toBe(false);
    expect(
      conditionSchema.safeParse({ licenceId: id, text: "CCTV at all entrances" }).success,
    ).toBe(true);
  });
});

describe("checkLicenceFile", () => {
  it("accepts a PDF, JPEG or PNG up to 10 MB", () => {
    expect(checkLicenceFile({ type: "application/pdf", size: 1000 })).toEqual({
      ok: true,
      ext: "pdf",
    });
    expect(checkLicenceFile({ type: "image/png", size: LICENCE_MAX_BYTES })).toEqual({
      ok: true,
      ext: "png",
    });
  });
  it("refuses SVG (it can carry script) and anything else", () => {
    expect(checkLicenceFile({ type: "image/svg+xml", size: 100 })).toEqual({
      ok: false,
      reason: "type",
    });
    expect(checkLicenceFile({ type: "text/html", size: 100 })).toEqual({
      ok: false,
      reason: "type",
    });
  });
  it("refuses files over 10 MB and empty files", () => {
    expect(checkLicenceFile({ type: "application/pdf", size: LICENCE_MAX_BYTES + 1 })).toEqual({
      ok: false,
      reason: "size",
    });
    expect(checkLicenceFile({ type: "application/pdf", size: 0 })).toEqual({
      ok: false,
      reason: "size",
    });
  });
});

describe("licenceCopyPath", () => {
  it("accepts only <org>/<licence>/<name> for this org and licence", () => {
    const org = "11111111-1111-4111-8111-111111111111";
    expect(licenceCopyPath(`${org}/${id}/a.pdf`, org, id)).toBe(true);
    expect(licenceCopyPath(`${id}/${org}/a.pdf`, org, id)).toBe(false);
    expect(licenceCopyPath(`${org}/${id}/../x.pdf`, org, id)).toBe(false);
    expect(licenceCopyPath(`${org}/${id}/sub/a.pdf`, org, id)).toBe(false);
  });
});
