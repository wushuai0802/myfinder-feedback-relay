import assert from "node:assert/strict";
import { createHash, webcrypto } from "node:crypto";
import { test } from "node:test";
import { createHandler } from "../handler.js";

const NOW = Date.parse("2026-12-22T09:00:00.000Z");
const ADDRESS = "198.51.100.42";
const DEV_1 = "1".repeat(64);
const DEV_2 = "2".repeat(64);
const DEV_3 = "3".repeat(64);
const DEV_4 = "4".repeat(64);
const DEV_5 = "5".repeat(64);
const DEV_6 = "6".repeat(64);

function toBase64Url(bytes) {
  return Buffer.from(bytes).toString("base64").replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/g, "");
}

function fromBase64Url(segment) {
  const mod = segment.length % 4;
  const padded = segment.replace(/-/g, "+").replace(/_/g, "/") + (mod === 2 ? "==" : mod === 3 ? "=" : "");
  return new Uint8Array(Buffer.from(padded, "base64"));
}

async function generateRsaPair() {
  const pair = await webcrypto.subtle.generateKey(
    {
      name: "RSASSA-PKCS1-v1_5",
      modulusLength: 2048,
      publicExponent: new Uint8Array([1, 0, 1]),
      hash: "SHA-256",
    },
    true,
    ["sign", "verify"],
  );
  return {
    privateKey: pair.privateKey,
    publicKey: pair.publicKey,
    privateJwk: await webcrypto.subtle.exportKey("jwk", pair.privateKey),
    publicJwk: await webcrypto.subtle.exportKey("jwk", pair.publicKey),
  };
}

async function signSupporterToken(privateKey, payloadObj) {
  const payloadBytes = new TextEncoder().encode(JSON.stringify(payloadObj));
  const sig = new Uint8Array(await webcrypto.subtle.sign("RSASSA-PKCS1-v1_5", privateKey, payloadBytes));
  return `MF-SUP1.${toBase64Url(payloadBytes)}.${toBase64Url(sig)}`;
}

async function verifyLease(lease, leasePublicKey) {
  assert.ok(typeof lease === "string" && lease.startsWith("MF-LEASE1."));
  const rest = lease.slice("MF-LEASE1.".length);
  const dot = rest.indexOf(".");
  assert.ok(dot > 0);
  const payloadBytes = fromBase64Url(rest.slice(0, dot));
  const sigBytes = fromBase64Url(rest.slice(dot + 1));
  const ok = await webcrypto.subtle.verify("RSASSA-PKCS1-v1_5", leasePublicKey, sigBytes, payloadBytes);
  assert.equal(ok, true);
  return JSON.parse(new TextDecoder().decode(payloadBytes));
}

function fakeCasR2({ injectOneConflict = false } = {}) {
  const objects = new Map();
  let seq = 0;
  let conflictedOnce = false;
  const makeEtag = () => `e${++seq}`;
  return {
    seed(key, bytes) {
      const buf = new Uint8Array(bytes);
      objects.set(key, { bytes: buf, size: buf.byteLength, etag: makeEtag(), httpEtag: `"${seq}"` });
    },
    async head(key) {
      const entry = objects.get(key);
      if (!entry) return null;
      return { size: entry.size, etag: entry.etag, httpEtag: entry.httpEtag };
    },
    async get(key) {
      const entry = objects.get(key);
      if (!entry) return null;
      const copy = new Uint8Array(entry.bytes);
      return {
        body: copy,
        size: entry.size,
        etag: entry.etag,
        httpEtag: entry.httpEtag,
        async text() { return new TextDecoder().decode(copy); },
        async json() { return JSON.parse(new TextDecoder().decode(copy)); },
        async arrayBuffer() { return copy.buffer; },
      };
    },
    async put(key, data, options = {}) {
      const existing = objects.get(key);
      if (injectOneConflict && !conflictedOnce && key.startsWith("meta/supporter-bindings/v1/")) {
        conflictedOnce = true;
        return null;
      }
      if (options.onlyIf) {
        if (options.onlyIf.etagDoesNotMatch === "*" && existing) return null;
        if (options.onlyIf.etagMatches && (!existing || existing.etag !== options.onlyIf.etagMatches)) return null;
      }
      const buf = data instanceof Uint8Array ? new Uint8Array(data) : new Uint8Array(data);
      const etag = makeEtag();
      objects.set(key, { bytes: buf, size: buf.byteLength, etag, httpEtag: `"${seq}"` });
      return { etag, size: buf.byteLength };
    },
  };
}

function postJson(url, body) {
  return new Request(url, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
}

test("supporter activation enforces device caps across primary & supporter-2026 keys, idempotency, CAS retry, and lease signing", async () => {
  const primary = await generateRsaPair();
  const sub2026 = await generateRsaPair();
  const leaseKey = await generateRsaPair();
  const store = fakeCasR2({ injectOneConflict: true });
  let clock = NOW;

  const handler = createHandler({
    token: "",
    disabled: true,
    imagesDisabled: true,
    updateStore: store,
    supporterPublicJwk: primary.publicJwk,
    supporterSubPublicJwks: { "supporter-2026": sub2026.publicJwk },
    supporterLeasePrivateJwk: JSON.stringify(leaseKey.privateJwk),
    now: () => clock,
  });

  const supToken = await signSupporterToken(sub2026.privateKey, {
    v: 1,
    app: "myfinder-device-battery",
    nick: "胖子小友",
    badge: "star",
    tier: "supporter",
    issued: "2026-12-22",
    key_id: "supporter-2026",
    jti: "sup-test-001",
    max_dev: 3,
  });

  // First activation hits one simulated R2 CAS conflict and retries cleanly.
  const r1 = await handler(postJson("https://fb.ugnas.cc/supporter/v1/activate", { schema: 1, token: supToken, deviceId: DEV_1 }), ADDRESS);
  assert.equal(r1.status, 200);
  const b1 = await r1.json();
  assert.equal(b1.usedDevices, 1);
  assert.equal(b1.maxDevices, 3);
  assert.equal(b1.alreadyBound, false);
  const lease1 = await verifyLease(b1.lease, leaseKey.publicKey);
  const expectedHash = createHash("sha256").update(supToken).digest("hex");
  assert.equal(lease1.token_hash, expectedHash);
  assert.equal(lease1.device_id, DEV_1);
  assert.equal(lease1.max_dev, 3);
  assert.equal(lease1.used_dev, 1);
  assert.equal(lease1.key_id, "lease-2026");

  // Re-activating same device is idempotent and does not consume a new slot.
  const r1b = await handler(postJson("https://fb.ugnas.cc/supporter/v1/activate", { schema: 1, token: supToken, deviceId: DEV_1 }), ADDRESS);
  assert.equal(r1b.status, 200);
  const b1b = await r1b.json();
  assert.equal(b1b.usedDevices, 1);
  assert.equal(b1b.alreadyBound, true);

  // Devices 2 and 3 succeed; device 4 is blocked.
  const r2 = await handler(postJson("https://fb.ugnas.cc/supporter/v1/activate", { schema: 1, token: supToken, deviceId: DEV_2 }), ADDRESS);
  assert.equal(r2.status, 200);
  const r3 = await handler(postJson("https://fb.ugnas.cc/supporter/v1/activate", { schema: 1, token: supToken, deviceId: DEV_3 }), ADDRESS);
  assert.equal(r3.status, 200);
  const r4 = await handler(postJson("https://fb.ugnas.cc/supporter/v1/activate", { schema: 1, token: supToken, deviceId: DEV_4 }), ADDRESS);
  assert.equal(r4.status, 403);
  assert.deepEqual(await r4.json(), { error: "device_limit_reached", maxDevices: 3, usedDevices: 3 });

  // Deactivate device 1 -> frees slot for device 4; immediate second unbind hits 90-day cooldown.
  const d1 = await handler(postJson("https://fb.ugnas.cc/supporter/v1/deactivate", { schema: 1, token: supToken, deviceId: DEV_1 }), ADDRESS);
  assert.equal(d1.status, 200);
  assert.deepEqual(await d1.json(), { schema: 1, unbound: true, usedDevices: 2, maxDevices: 3 });

  const r4Retry = await handler(postJson("https://fb.ugnas.cc/supporter/v1/activate", { schema: 1, token: supToken, deviceId: DEV_4 }), ADDRESS);
  assert.equal(r4Retry.status, 200);
  assert.equal((await r4Retry.json()).usedDevices, 3);

  const d2Early = await handler(postJson("https://fb.ugnas.cc/supporter/v1/deactivate", { schema: 1, token: supToken, deviceId: DEV_2 }), ADDRESS);
  assert.equal(d2Early.status, 403);
  const d2Body = await d2Early.json();
  assert.equal(d2Body.error, "unbind_cooldown");
  assert.equal(d2Body.retryAfterDays, 90);

  // After 90 days cooldown elapses, unbind succeeds again.
  clock += 90 * 24 * 60 * 60 * 1000;
  const d2Later = await handler(postJson("https://fb.ugnas.cc/supporter/v1/deactivate", { schema: 1, token: supToken, deviceId: DEV_2 }), ADDRESS);
  assert.equal(d2Later.status, 200);
  assert.equal((await d2Later.json()).unbound, true);

  // Founder token without explicit max_dev defaults to 5 devices.
  const founderToken = await signSupporterToken(primary.privateKey, {
    v: 1,
    app: "myfinder-device-battery",
    nick: "曜金大佬",
    badge: "shield",
    tier: "founder",
    issued: "2026-12-22",
    key_id: "primary",
  });
  for (const dev of [DEV_1, DEV_2, DEV_3, DEV_4, DEV_5]) {
    const res = await handler(postJson("https://fb.ugnas.cc/supporter/v1/activate", { schema: 1, token: founderToken, deviceId: dev }), ADDRESS);
    assert.equal(res.status, 200);
  }
  const f6 = await handler(postJson("https://fb.ugnas.cc/supporter/v1/activate", { schema: 1, token: founderToken, deviceId: DEV_6 }), ADDRESS);
  assert.equal(f6.status, 403);
  assert.equal((await f6.json()).error, "device_limit_reached");
});

test("sponsor direct downloads require bound X-MyFinder-Device for max_dev tokens while keeping legacy tokens compatible", async () => {
  const primary = await generateRsaPair();
  const leaseKey = await generateRsaPair();
  const store = fakeCasR2();
  store.seed("update/v2/packages/2.0.1-beta.3/SHA256SUMS.txt", new TextEncoder().encode("abc  pkg.zip\n"));

  const revokedToken = await signSupporterToken(primary.privateKey, {
    v: 1,
    app: "myfinder-device-battery",
    nick: "Leaked",
    badge: "coffee",
    tier: "coffee",
    issued: "2026-12-22",
    key_id: "primary",
    max_dev: 3,
  });
  const revokedHash = createHash("sha256").update(revokedToken).digest("hex");

  const handler = createHandler({
    token: "",
    disabled: true,
    imagesDisabled: true,
    updateStore: store,
    supporterPublicJwk: primary.publicJwk,
    supporterLeasePrivateJwk: leaseKey.privateJwk,
    supporterRevokedHashes: revokedHash,
    now: () => NOW,
  });

  const legacyCoffee = await signSupporterToken(primary.privateKey, {
    v: 1,
    app: "myfinder-device-battery",
    nick: "LegacyCoffee",
    badge: "coffee",
    tier: "coffee",
    issued: "2026-12-10",
    key_id: "primary",
  });
  const limitedCoffee = await signSupporterToken(primary.privateKey, {
    v: 1,
    app: "myfinder-device-battery",
    nick: "NewCoffee",
    badge: "coffee",
    tier: "coffee",
    issued: "2026-12-22",
    key_id: "primary",
    jti: "sup-coffee-1",
    max_dev: 3,
  });

  // Legacy token without max_dev keeps working without X-MyFinder-Device.
  const legRes = await handler(
    new Request("https://fb.ugnas.cc/update/v2/sponsor/2.0.1-beta.3/SHA256SUMS.txt", {
      headers: { "X-MyFinder-Supporter": legacyCoffee },
    }),
    ADDRESS,
  );
  assert.equal(legRes.status, 200);
  assert.equal(legRes.headers.get("vary"), "X-MyFinder-Supporter, X-MyFinder-Device");

  // New max_dev token without device header or unbound device is rejected.
  const noDev = await handler(
    new Request("https://fb.ugnas.cc/update/v2/sponsor/2.0.1-beta.3/SHA256SUMS.txt", {
      headers: { "X-MyFinder-Supporter": limitedCoffee },
    }),
    ADDRESS,
  );
  assert.equal(noDev.status, 403);
  assert.deepEqual(await noDev.json(), { error: "device_not_bound" });

  // Bind DEV_1, then sponsor download succeeds for DEV_1 and still rejects DEV_2.
  const actRes = await handler(postJson("https://fb.ugnas.cc/supporter/v1/activate", { schema: 1, token: limitedCoffee, deviceId: DEV_1 }), ADDRESS);
  assert.equal(actRes.status, 200);

  const okRes = await handler(
    new Request("https://fb.ugnas.cc/update/v2/sponsor/2.0.1-beta.3/SHA256SUMS.txt", {
      headers: { "X-MyFinder-Supporter": limitedCoffee, "X-MyFinder-Device": DEV_1 },
    }),
    ADDRESS,
  );
  assert.equal(okRes.status, 200);

  const wrongDev = await handler(
    new Request("https://fb.ugnas.cc/update/v2/sponsor/2.0.1-beta.3/SHA256SUMS.txt", {
      headers: { "X-MyFinder-Supporter": limitedCoffee, "X-MyFinder-Device": DEV_2 },
    }),
    ADDRESS,
  );
  assert.equal(wrongDev.status, 403);
  assert.deepEqual(await wrongDev.json(), { error: "device_not_bound" });

  // Revoked token cannot activate or deactivate.
  const revAct = await handler(postJson("https://fb.ugnas.cc/supporter/v1/activate", { schema: 1, token: revokedToken, deviceId: DEV_1 }), ADDRESS);
  assert.equal(revAct.status, 403);
  assert.equal((await revAct.json()).error, "revoked");
  const revDeact = await handler(postJson("https://fb.ugnas.cc/supporter/v1/deactivate", { schema: 1, token: revokedToken, deviceId: DEV_1 }), ADDRESS);
  assert.equal(revDeact.status, 403);
  assert.equal((await revDeact.json()).error, "revoked");

  // Malformed activation payload returns 400 invalid.
  const badRes = await handler(postJson("https://fb.ugnas.cc/supporter/v1/activate", {}), ADDRESS);
  assert.equal(badRes.status, 400);
  assert.deepEqual(await badRes.json(), { error: "invalid" });
});

test("activation fails closed with 503 lease_unavailable when lease private key is not configured", async () => {
  const primary = await generateRsaPair();
  const store = fakeCasR2();
  const handler = createHandler({
    token: "",
    disabled: true,
    imagesDisabled: true,
    updateStore: store,
    supporterPublicJwk: primary.publicJwk,
    now: () => NOW,
  });
  const tok = await signSupporterToken(primary.privateKey, {
    v: 1,
    app: "myfinder-device-battery",
    nick: "Tester",
    badge: "coffee",
    tier: "coffee",
    issued: "2026-12-22",
    key_id: "primary",
    max_dev: 3,
  });
  const res = await handler(postJson("https://fb.ugnas.cc/supporter/v1/activate", { schema: 1, token: tok, deviceId: DEV_1 }), ADDRESS);
  assert.equal(res.status, 503);
  assert.deepEqual(await res.json(), { error: "lease_unavailable" });
});
