// The webhook signing scheme Taventra Hub accepts (generic, per connection):
//
//   X-Taventra-Delivery:  a unique delivery id ([A-Za-z0-9._:-], 1–120 characters)
//   X-Taventra-Timestamp: Unix seconds; must be within 5 minutes of the server clock
//   X-Taventra-Signature: "sha256=" + hex HMAC-SHA256 of "<timestamp>.<delivery id>.<body>"
//                         with the connection's signing secret
//   X-Taventra-Event:     optional event type
//
// The intake verifies it in the database (public.integration_webhook_intake), where the
// secret lives in Vault, so the web server never holds it. This module computes the same
// signature for mock senders and tests. A real vendor that signs differently needs its own
// verifier added to that function in a reviewed migration.
import { createHmac, timingSafeEqual } from "node:crypto";

export const WEBHOOK_HEADERS = {
  delivery: "x-taventra-delivery",
  timestamp: "x-taventra-timestamp",
  signature: "x-taventra-signature",
  event: "x-taventra-event",
} as const;

export const WEBHOOK_TOLERANCE_SECONDS = 300;
export const WEBHOOK_MAX_BYTES = 262_144;

export function signWebhook(
  secret: string,
  timestamp: number,
  deliveryId: string,
  body: string,
): string {
  const mac = createHmac("sha256", secret).update(`${timestamp}.${deliveryId}.${body}`, "utf8");
  return `sha256=${mac.digest("hex")}`;
}

export function verifyWebhookSignature(args: {
  secret: string;
  timestamp: number;
  deliveryId: string;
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
  const expected = Buffer.from(
    signWebhook(args.secret, args.timestamp, args.deliveryId, args.body),
  );
  const given = Buffer.from(args.signature.toLowerCase());
  if (expected.length !== given.length || !timingSafeEqual(expected, given)) return "bad_signature";
  return "ok";
}
