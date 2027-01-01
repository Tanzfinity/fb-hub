import { expect, it } from "vitest";
import { orLost } from "./lost";

it("a lost connection is an answer in the form, not a broken page", async () => {
  expect(await orLost(Promise.reject(new TypeError("Failed to fetch")), "Lost", (k) => k)).toEqual({
    status: "error",
    message: "Lost",
  });
  expect(await orLost(Promise.resolve({ status: "success" }), "Lost", (k) => k)).toEqual({
    status: "success",
  });
});

it("a redirect by the server still happens", async () => {
  const redirect = Object.assign(new Error("NEXT_REDIRECT"), {
    digest: "NEXT_REDIRECT;replace;/sign-in;307;",
  });
  await expect(orLost(Promise.reject(redirect), "Lost", (k) => k)).rejects.toBe(redirect);
});
