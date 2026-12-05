import { createHmac, timingSafeEqual } from "node:crypto";
import { VeriBulkSignatureError } from "./errors.js";
import type { WebhookEvent } from "./types.js";

export const SIGNATURE_HEADER = "x-veribulk-signature";
export const EVENT_HEADER = "x-veribulk-event";

type Payload = string | Uint8Array;

/** Returns the expected `X-VeriBulk-Signature` value: `sha256=<hex HMAC-SHA256 of the raw body>`. */
export function computeSignature(payload: Payload, secret: string): string {
  return "sha256=" + createHmac("sha256", secret).update(payload).digest("hex");
}

/** Constant-time comparison of a signature header against the raw request body. */
export function verifySignature(
  payload: Payload,
  signature: string | null | undefined,
  secret: string,
): boolean {
  if (!signature || !secret) return false;
  let provided = signature.trim();
  if (!provided.startsWith("sha256=")) provided = `sha256=${provided}`;
  const expected = Buffer.from(computeSignature(payload, secret));
  const actual = Buffer.from(provided);
  return expected.length === actual.length && timingSafeEqual(expected, actual);
}

/** Verifies the signature and returns the parsed event. Throws VeriBulkSignatureError on mismatch. */
export function constructEvent<T = WebhookEvent>(
  payload: Payload,
  signature: string | null | undefined,
  secret: string,
): T {
  if (!verifySignature(payload, signature, secret)) {
    throw new VeriBulkSignatureError("Invalid VeriBulk webhook signature");
  }
  const text =
    typeof payload === "string" ? payload : new TextDecoder().decode(payload);
  return JSON.parse(text) as T;
}
