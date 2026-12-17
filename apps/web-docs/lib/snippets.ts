/**
 * Code readers copy into their servers. The webhook verifiers are run by snippets.test.ts against
 * a signature made by the API's own signer, so a change on either side breaks the build.
 */

/** Seconds a signature stays valid: rejects replays of old requests. */
export const SIGNATURE_TOLERANCE_SECONDS = 300;

export const VERIFY_NODE = `import crypto from 'node:crypto';

const TOLERANCE_SECONDS = ${SIGNATURE_TOLERANCE_SECONDS};

/** True if the request came from Payvo. rawBody is the body exactly as received. */
export function verifyPayvoSignature(rawBody, header, secret, now = Date.now()) {
  const parts = Object.fromEntries(
    (header ?? '').split(',').map((part) => {
      const i = part.indexOf('=');
      return [part.slice(0, i).trim(), part.slice(i + 1)];
    }),
  );
  const t = Number(parts.t);
  if (!Number.isInteger(t) || Math.abs(now / 1000 - t) > TOLERANCE_SECONDS) return false;

  const expected = crypto.createHmac('sha256', secret).update(\`\${t}.\${rawBody}\`).digest();
  const given = Buffer.from(parts.v1 ?? '', 'hex');
  return given.length === expected.length && crypto.timingSafeEqual(given, expected);
}`;

export const HANDLER_NODE = `import express from 'express';
import { verifyPayvoSignature } from './verify-payvo.js';

const app = express();

// The raw body: re-serialised JSON would not match the signature.
app.post('/webhooks/payvo', express.raw({ type: 'application/json' }), async (req, res) => {
  const body = req.body.toString('utf8');
  if (!verifyPayvoSignature(body, req.get('payvo-signature'), process.env.PAYVO_WEBHOOK_SECRET)) {
    return res.status(400).send('Invalid signature');
  }

  const event = JSON.parse(body);
  // Retries send the same event id: skip ids you have already handled.
  if (await alreadyHandled(event.id)) return res.sendStatus(200);

  switch (event.type) {
    case 'payment.succeeded':
      await fulfilOrder(event.data.reference, event.data);
      break;
    case 'refund.succeeded':
      await markRefunded(event.data.paymentId, event.data.amount);
      break;
  }
  await markHandled(event.id);
  res.sendStatus(200);
});`;

export const VERIFY_PYTHON = `from __future__ import annotations

import hashlib
import hmac
import time

TOLERANCE_SECONDS = ${SIGNATURE_TOLERANCE_SECONDS}


def verify_payvo_signature(raw_body: bytes, header: str, secret: str, now: float | None = None) -> bool:
    """True if the request came from Payvo. raw_body is the body exactly as received."""
    parts = dict(p.split("=", 1) for p in (header or "").split(",") if "=" in p)
    try:
        t = int(parts["t"])
    except (KeyError, ValueError):
        return False
    if abs((now or time.time()) - t) > TOLERANCE_SECONDS:
        return False

    expected = hmac.new(secret.encode(), f"{t}.".encode() + raw_body, hashlib.sha256).hexdigest()
    return hmac.compare_digest(expected, parts.get("v1", ""))`;

export const HANDLER_PYTHON = `import json
import os

from flask import Flask, request

from verify_payvo import verify_payvo_signature

app = Flask(__name__)


@app.post("/webhooks/payvo")
def payvo_webhook():
    body = request.get_data()  # raw bytes, before any JSON parsing
    if not verify_payvo_signature(body, request.headers.get("Payvo-Signature", ""), os.environ["PAYVO_WEBHOOK_SECRET"]):
        return "Invalid signature", 400

    event = json.loads(body)
    # Retries send the same event id: skip ids you have already handled.
    if already_handled(event["id"]):
        return "", 200

    if event["type"] == "payment.succeeded":
        fulfil_order(event["data"]["reference"], event["data"])
    elif event["type"] == "refund.succeeded":
        mark_refunded(event["data"]["paymentId"], event["data"]["amount"])

    mark_handled(event["id"])
    return "", 200`;
