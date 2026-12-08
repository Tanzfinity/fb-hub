// The webhook signing scheme Taventra Hub accepts (generic, per connection; version 2,
// migration 20261209400300):
//
//   X-Taventra-Delivery:  a unique delivery id, ^[A-Za-z0-9_-]{1,128}$ (no dots)
//   X-Taventra-Timestamp: Unix seconds; must be within 5 minutes of the server clock
//   X-Taventra-Event:     optional event type, ^[A-Za-z0-9._:-]{1,80}$
//   X-Taventra-Signature: "sha256=" + hex HMAC-SHA256, with the connection's signing secret, of
//                         <timestamp> LF <delivery id> LF <event type or empty> LF <body>
//
// No field before the body can contain a newline, so the boundaries are fixed: a captured
// delivery cannot be re-split under another id or event type. The intake verifies it in the
// database (public.integration_webhook_intake), where the secret lives in Vault, so the web
// server never holds it. This module computes the same signature for mock senders and tests.
// A real vendor that signs differently needs its own verifier in a reviewed migration.
import { createHmac, timingSafeEqual } from "node:crypto";

export const WEBHOOK_HEADERS = {
  delivery: "x-taventra-delivery",
  timestamp: "x-taventra-timestamp",
  signature: "x-taventra-signature",
  event: "x-taventra-event",
} as const;

export const WEBHOOK_TOLERANCE_SECONDS = 300;
export const WEBHOOK_MAX_BYTES = 262_144;
export const DELIVERY_ID = /^[A-Za-z0-9_-]{1,128}$/;
export const EVENT_TYPE = /^[A-Za-z0-9._:-]{1,80}$/;

/** The exact string that is signed. */
export function signedString(
  timestamp: number,
  deliveryId: string,
  eventType: string | null,
  body: string,
): string {
  return `${timestamp}\n${deliveryId}\n${eventType ?? ""}\n${body}`;
}

export function signWebhook(
  secret: string,
  timestamp: number,
  deliveryId: string,
  eventType: string | null,
  body: string,
): string {
  const mac = createHmac("sha256", secret).update(
    signedString(timestamp, deliveryId, eventType, body),
    "utf8",
  );
  return `sha256=${mac.digest("hex")}`;
}

export function verifyWebhookSignature(args: {
  secret: string;
  timestamp: number;
  deliveryId: string;
  eventType: string | null;
  body: string;
  signature: string;
  nowSeconds: number;
}): "ok" | "stale" | "bad_signature" {
  if (
    !Number.isInteger(args.timestamp) ||
    Math.abs(args.nowSeconds - args.timestamp) > WEBHOOK_TOLERANCE_SECONDS
  ) {
    return "stale";
  }
  if (!DELIVERY_ID.test(args.deliveryId)) return "bad_signature";
  const expected = Buffer.from(
    signWebhook(args.secret, args.timestamp, args.deliveryId, args.eventType, args.body),
  );
  const given = Buffer.from(args.signature.toLowerCase());
  if (expected.length !== given.length || !timingSafeEqual(expected, given)) return "bad_signature";
  return "ok";
}
