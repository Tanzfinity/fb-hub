import { describe, expect, it } from "vitest";
import { connectionSchema, ENDPOINT_KEYS, roomsSchema, syncState } from "./schemas";

const live = {
  mode: "live",
  siteId: "SITE01",
  interfaceId: "1234",
  operatorCode: "OPS",
  endpointKey: "rezlynx_gateway",
  password: "secret-pass",
  roomsToSell: "80",
};

describe("connectionSchema", () => {
  it("accepts a complete live connection and converts the numbers", () => {
    const parsed = connectionSchema.safeParse(live);
    expect(parsed.success).toBe(true);
    if (parsed.success && parsed.data.mode === "live") {
      expect(parsed.data.interfaceId).toBe(1234);
      expect(parsed.data.roomsToSell).toBe(80);
      expect(parsed.data.password).toBe("secret-pass");
    }
  });

  it.each(["siteId", "interfaceId", "operatorCode", "endpointKey"] as const)(
    "requires %s in live mode",
    (field) => {
      expect(connectionSchema.safeParse({ ...live, [field]: "" }).success).toBe(false);
      expect(connectionSchema.safeParse({ ...live, [field]: null }).success).toBe(false);
    },
  );

  it("lets a live edit leave the password out (the saved one is kept)", () => {
    const parsed = connectionSchema.safeParse({ ...live, password: "" });
    expect(parsed.success).toBe(true);
    if (parsed.success && parsed.data.mode === "live") expect(parsed.data.password).toBeNull();
  });

  it("limits the live field lengths and the interface number", () => {
    expect(connectionSchema.safeParse({ ...live, siteId: "x".repeat(40) }).success).toBe(true);
    expect(connectionSchema.safeParse({ ...live, siteId: "x".repeat(41) }).success).toBe(false);
    expect(connectionSchema.safeParse({ ...live, interfaceId: "0" }).success).toBe(false);
    expect(connectionSchema.safeParse({ ...live, interfaceId: "99999" }).success).toBe(true);
    expect(connectionSchema.safeParse({ ...live, interfaceId: "100000" }).success).toBe(false);
    expect(connectionSchema.safeParse({ ...live, interfaceId: "12.5" }).success).toBe(false);
    expect(connectionSchema.safeParse({ ...live, password: "x".repeat(128) }).success).toBe(true);
    expect(connectionSchema.safeParse({ ...live, password: "x".repeat(129) }).success).toBe(false);
  });

  it("needs none of the live fields in practice mode", () => {
    const parsed = connectionSchema.safeParse({
      mode: "practice",
      siteId: "",
      interfaceId: "",
      operatorCode: "",
      endpointKey: "",
      password: "",
      roomsToSell: "",
    });
    expect(parsed.success).toBe(true);
    if (parsed.success) expect(parsed.data.roomsToSell).toBeNull();
    expect(connectionSchema.safeParse({ mode: "practice" }).success).toBe(true);
  });

  it("never carries a password in practice mode", () => {
    const parsed = connectionSchema.safeParse({ ...live, mode: "practice" });
    expect(parsed.success).toBe(true);
    if (parsed.success) expect("password" in parsed.data).toBe(false);
  });

  it("rejects an unknown endpoint key in either mode", () => {
    expect(connectionSchema.safeParse({ ...live, endpointKey: "evil_host" }).success).toBe(false);
    expect(
      connectionSchema.safeParse({ mode: "practice", endpointKey: "https://example.com/" }).success,
    ).toBe(false);
    expect(ENDPOINT_KEYS).toEqual(["rezlynx_gateway"]);
  });

  it("limits the operator code to 40 characters, the database limit (ruling R9)", () => {
    expect(connectionSchema.safeParse({ ...live, operatorCode: "x".repeat(40) }).success).toBe(
      true,
    );
    expect(connectionSchema.safeParse({ ...live, operatorCode: "x".repeat(41) }).success).toBe(
      false,
    );
    expect(
      connectionSchema.safeParse({ mode: "practice", operatorCode: "x".repeat(41) }).success,
    ).toBe(false);
  });

  it("rejects an unknown mode", () => {
    expect(connectionSchema.safeParse({ ...live, mode: "test" }).success).toBe(false);
  });

  it("rejects rooms to sell of 0 or 5001 and accepts 1 and 5000", () => {
    expect(connectionSchema.safeParse({ ...live, roomsToSell: "0" }).success).toBe(false);
    expect(connectionSchema.safeParse({ ...live, roomsToSell: "5001" }).success).toBe(false);
    expect(connectionSchema.safeParse({ ...live, roomsToSell: "1" }).success).toBe(true);
    expect(connectionSchema.safeParse({ ...live, roomsToSell: "5000" }).success).toBe(true);
    expect(connectionSchema.safeParse({ mode: "practice", roomsToSell: "0" }).success).toBe(false);
    expect(connectionSchema.safeParse({ mode: "practice", roomsToSell: "5001" }).success).toBe(
      false,
    );
  });
});

describe("roomsSchema", () => {
  it("accepts 1 to 5000 or empty (cleared) and rejects 0 or 5001", () => {
    expect(roomsSchema.safeParse({ roomsToSell: "1" }).success).toBe(true);
    expect(roomsSchema.safeParse({ roomsToSell: "5000" }).success).toBe(true);
    expect(roomsSchema.safeParse({ roomsToSell: "" }).data).toEqual({ roomsToSell: null });
    expect(roomsSchema.safeParse({ roomsToSell: "0" }).success).toBe(false);
    expect(roomsSchema.safeParse({ roomsToSell: "5001" }).success).toBe(false);
  });
});

describe("syncState", () => {
  it("maps each stored status to one display state", () => {
    expect(syncState({ last_status: null, last_error_code: null })).toBe("never");
    expect(syncState({ last_status: "ok", last_error_code: null })).toBe("ok");
    expect(syncState({ last_status: "partial", last_error_code: null })).toBe("partial");
    expect(syncState({ last_status: "error", last_error_code: "auth" })).toBe("auth");
    expect(syncState({ last_status: "error", last_error_code: "timeout" })).toBe("timeout");
    expect(syncState({ last_status: "error", last_error_code: "fault" })).toBe("fault");
    // An error without a known code still reads as an error, never as fine.
    expect(syncState({ last_status: "error", last_error_code: null })).toBe("fault");
  });
});
