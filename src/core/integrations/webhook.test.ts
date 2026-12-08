import { describe, expect, it, vi } from "vitest";
import { integrationRegistry } from "./index";
import { readIntegrationFlags } from "./flags";
import { signWebhook, verifyWebhookSignature, WEBHOOK_MAX_BYTES } from "./signature";
import { memoryStore } from "./store";
import { handleWebhookRequest, processWebhookDelivery, type IntakeCall } from "./webhook";

const CONN = "6f1c2a51-0c1e-4b8e-9a51-6f0e2b3c4d5e";
const SECRET = "test-secret-not-real";
const NOW = 1_765_000_000;
const flagsOn = readIntegrationFlags({
  INTEGRATIONS_ENABLED: "true",
  INTEGRATIONS_PROVIDERS: "mock_pms,rezlynx",
  NODE_ENV: "test",
});

function request(body: string, over: Record<string, string> = {}, method = "POST") {
  const headers: Record<string, string> = {
    "content-type": "application/json",
    "x-taventra-delivery": "d-1",
    "x-taventra-timestamp": String(NOW),
    "x-taventra-signature": signWebhook(SECRET, NOW, "d-1", body),
    ...over,
  };
  return new Request("https://example.test/api/integrations/webhooks/mock_pms/" + CONN, {
    method,
    headers,
    body: method === "POST" ? body : undefined,
  });
}

/** A stand-in for public.integration_webhook_intake that verifies like the database does. */
function fakeIntake(): IntakeCall & { seen: Set<string> } {
  const seen = new Set<string>();
  const fn = (async (a) => {
    const v = verifyWebhookSignature({
      secret: SECRET,
      timestamp: a.timestamp,
      deliveryId: a.deliveryId,
      body: a.body,
      signature: a.signature,
      nowSeconds: NOW,
    });
    if (v !== "ok") return v;
    if (seen.has(a.deliveryId)) return "duplicate";
    seen.add(a.deliveryId);
    return "stored";
  }) as IntakeCall & { seen: Set<string> };
  fn.seen = seen;
  return fn;
}

const params = { provider: "mock_pms", connectionId: CONN };
const deps = (over: Partial<Parameters<typeof handleWebhookRequest>[2]> = {}) => ({
  flags: flagsOn,
  registry: integrationRegistry,
  intake: fakeIntake(),
  log: () => undefined,
  ...over,
});
const body = JSON.stringify({ id: "2026-12-08", data: { arrivals_rooms: 4 } });

describe("webhook intake route", () => {
  it("returns 404 while integrations are off, without calling the database", async () => {
    const intake = vi.fn<IntakeCall>();
    const res = await handleWebhookRequest(
      request(body),
      params,
      deps({ flags: readIntegrationFlags({}), intake }),
    );
    expect(res.status).toBe(404);
    expect(intake).not.toHaveBeenCalled();
  });

  it("returns 404 for unknown providers, providers without webhooks and bad connection ids", async () => {
    expect(
      (await handleWebhookRequest(request(body), { ...params, provider: "nobody" }, deps())).status,
    ).toBe(404);
    expect(
      (await handleWebhookRequest(request(body), { ...params, provider: "rezlynx" }, deps()))
        .status,
    ).toBe(404);
    expect(
      (await handleWebhookRequest(request(body), { ...params, connectionId: "x" }, deps())).status,
    ).toBe(404);
  });

  it("stores a signed delivery once, then answers duplicate", async () => {
    const d = deps();
    const first = await handleWebhookRequest(request(body), params, d);
    expect(first.status).toBe(202);
    expect(await first.json()).toEqual({ result: "stored" });
    const again = await handleWebhookRequest(request(body), params, d);
    expect(again.status).toBe(200);
    expect(await again.json()).toEqual({ result: "duplicate" });
  });

  it("refuses wrong signatures, stale timestamps and changed bodies with 401", async () => {
    const wrong = signWebhook("another-secret", NOW, "d-1", body);
    expect(
      (await handleWebhookRequest(request(body, { "x-taventra-signature": wrong }), params, deps()))
        .status,
    ).toBe(401);
    const old = NOW - 301;
    const stale = request(body, {
      "x-taventra-timestamp": String(old),
      "x-taventra-signature": signWebhook(SECRET, old, "d-1", body),
    });
    expect((await handleWebhookRequest(stale, params, deps())).status).toBe(401);
    const tampered = request(body.replace("4", "5"), {
      "x-taventra-signature": signWebhook(SECRET, NOW, "d-1", body),
    });
    expect((await handleWebhookRequest(tampered, params, deps())).status).toBe(401);
  });

  it("refuses missing or malformed headers, other content types and oversized bodies", async () => {
    expect(
      (await handleWebhookRequest(request(body, { "x-taventra-delivery": "" }), params, deps()))
        .status,
    ).toBe(400);
    expect(
      (await handleWebhookRequest(request(body, { "x-taventra-delivery": "a b" }), params, deps()))
        .status,
    ).toBe(400);
    expect(
      (
        await handleWebhookRequest(
          request(body, { "x-taventra-signature": "md5=abc" }),
          params,
          deps(),
        )
      ).status,
    ).toBe(400);
    expect(
      (await handleWebhookRequest(request(body, { "content-type": "text/plain" }), params, deps()))
        .status,
    ).toBe(415);
    const big = JSON.stringify({ id: "x", data: { a: "z".repeat(WEBHOOK_MAX_BYTES) } });
    expect((await handleWebhookRequest(request(big), params, deps())).status).toBe(413);
    expect((await handleWebhookRequest(request(body, {}, "GET"), params, deps())).status).toBe(405);
  });

  it("maps the database's answers: not found → 404, error → 503", async () => {
    expect(
      (await handleWebhookRequest(request(body), params, deps({ intake: async () => "not_found" })))
        .status,
    ).toBe(404);
    expect(
      (await handleWebhookRequest(request(body), params, deps({ intake: async () => "disabled" })))
        .status,
    ).toBe(404);
    expect(
      (
        await handleWebhookRequest(
          request(body),
          params,
          deps({ intake: async () => "bad_request" }),
        )
      ).status,
    ).toBe(400);
    expect(
      (await handleWebhookRequest(request(body), params, deps({ intake: async () => null })))
        .status,
    ).toBe(503);
    expect(
      (
        await handleWebhookRequest(
          request(body),
          params,
          deps({
            intake: async () => {
              throw new Error("db");
            },
          }),
        )
      ).status,
    ).toBe(503);
  });
});

describe("signature scheme", () => {
  it("signs timestamp, delivery id and body together", () => {
    const sig = signWebhook(SECRET, NOW, "d-1", body);
    expect(sig).toMatch(/^sha256=[0-9a-f]{64}$/);
    expect(signWebhook(SECRET, NOW, "d-2", body)).not.toBe(sig);
    expect(
      verifyWebhookSignature({
        secret: SECRET,
        timestamp: NOW,
        deliveryId: "d-1",
        body,
        signature: sig.toUpperCase().replace("SHA256=", "sha256="),
        nowSeconds: NOW + 299,
      }),
    ).toBe("ok");
    expect(
      verifyWebhookSignature({
        secret: SECRET,
        timestamp: NOW,
        deliveryId: "d-2",
        body,
        signature: sig,
        nowSeconds: NOW,
      }),
    ).toBe("bad_signature");
    expect(
      verifyWebhookSignature({
        secret: SECRET,
        timestamp: NOW,
        deliveryId: "d-1",
        body,
        signature: "sha256=00",
        nowSeconds: NOW,
      }),
    ).toBe("bad_signature");
  });
});

describe("processWebhookDelivery", () => {
  it("maps a delivery with the provider's handler and marks it processed", async () => {
    const m = memoryStore({});
    m.addWebhook("ev-1");
    const result = await processWebhookDelivery(
      "ev-1",
      {
        provider: "mock_pms",
        config: {},
        deliveryId: "d-1",
        eventType: "day.updated",
        payload: JSON.parse(body),
      },
      { registry: integrationRegistry, store: m.store, log: () => undefined },
    );
    expect(result).toEqual({
      ok: true,
      records: [
        {
          externalType: "pms_day",
          externalId: "2026-12-08",
          entityType: "pms_daily_figure",
          data: { arrivals_rooms: 4 },
        },
      ],
    });
    expect(m.webhooks.get("ev-1")).toEqual({ processed: true, error: null });
  });

  it("marks a delivery it cannot understand processed with a short error", async () => {
    const m = memoryStore({});
    m.addWebhook("ev-2");
    m.addWebhook("ev-3");
    const run = (id: string, provider: string, payload: unknown) =>
      processWebhookDelivery(
        id,
        { provider, config: {}, deliveryId: "d", eventType: null, payload },
        {
          registry: integrationRegistry,
          store: m.store,
          log: () => undefined,
        },
      );
    expect(await run("ev-2", "mock_pms", { id: "x", data: { "Bad Key": 1 } })).toEqual({
      ok: false,
      error: "payload not understood",
    });
    expect(await run("ev-3", "rezlynx", {})).toEqual({ ok: false, error: "no handler" });
    expect(m.webhooks.get("ev-2")).toEqual({ processed: true, error: "payload not understood" });
  });
});
