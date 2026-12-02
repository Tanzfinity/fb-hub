import { describe, expect, it } from "vitest";
import { isOwnPhotoPath } from "./constants";

const org = "11111111-1111-4111-8111-111111111111";
const me = "22222222-2222-4222-8222-222222222222";
const file = "33333333-3333-4333-8333-333333333333.jpg";

describe("isOwnPhotoPath", () => {
  it("accepts a photo in my own folder", () => {
    expect(isOwnPhotoPath(`${org}/${me}/${file}`, org, me)).toBe(true);
  });
  it("rejects someone else's folder, other organisations and path tricks", () => {
    expect(isOwnPhotoPath(`${org}/${org}/${file}`, org, me)).toBe(false);
    expect(isOwnPhotoPath(`${me}/${me}/${file}`, org, me)).toBe(false);
    expect(isOwnPhotoPath(`${org}/${me}/../x/${file}`, org, me)).toBe(false);
    expect(isOwnPhotoPath(`${org}/${me}/${file}.png`, org, me)).toBe(false);
  });
});
