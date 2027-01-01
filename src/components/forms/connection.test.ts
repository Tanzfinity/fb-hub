import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { notFound, redirect } from "next/navigation";
import { keepOnLoss } from "./connection";

const say = (key: string) => key;
const online = (value: boolean) => vi.stubGlobal("navigator", { onLine: value });
const lose = async (): Promise<{ status?: string; message?: string }> => {
  throw new TypeError("Failed to fetch");
};

afterEach(() => vi.unstubAllGlobals());

describe("keepOnLoss", () => {
  it("gives the answer of the action unchanged", async () => {
    online(true);
    await expect(keepOnLoss(async () => ({ status: "success" }), say)).resolves.toEqual({
      status: "success",
    });
  });

  it("without a connection nothing was sent: try again", async () => {
    online(false);
    await expect(keepOnLoss(lose, say)).resolves.toMatchObject({
      status: "error",
      message: "offline",
      retry: true,
    });
  });

  it("a connection lost on the way may have saved it: look first", async () => {
    online(true);
    await expect(keepOnLoss(lose, say)).resolves.toMatchObject({ message: "lost" });
  });

  it("but not for an action that is safe to send again", async () => {
    online(true);
    await expect(keepOnLoss(lose, say, { repeatable: true })).resolves.toMatchObject({
      message: "offline",
    });
  });

  it("a server that failed is not called a lost connection", async () => {
    online(true);
    const broken = async () => {
      throw new Error("An unexpected response was received from the server.");
    };
    await expect(keepOnLoss(broken, say)).resolves.toMatchObject({ message: "generic" });
  });

  it("lets a redirect and a page not found through", async () => {
    online(true);
    await expect(keepOnLoss(async () => redirect("/x"), say)).rejects.toThrow("NEXT_REDIRECT");
    await expect(keepOnLoss(async () => notFound(), say)).rejects.toThrow();
  });
});
