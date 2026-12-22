import assert from "node:assert/strict";
import { createHash, webcrypto } from "node:crypto";
import { test } from "node:test";
import { createHandler } from "../handler.js";

const NOW = Date.parse("2026-12-13T04:00:00.000Z");
const ADDRESS = "203.0.113.88";

function toBase64Url(bytes) {
  return Buffer.from(bytes).toString("base64").replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/g, "");
}

async function generateTestKeyPair() {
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
  const publicJwk = await webcrypto.subtle.exportKey("jwk", pair.publicKey);
  return { privateKey: pair.privateKey, publicJwk };
}

async function signSupporterToken(privateKey, payloadObj) {
  const payloadBytes = new TextEncoder().encode(JSON.stringify(payloadObj));
  const sig = new Uint8Array(await webcrypto.subtle.sign("RSASSA-PKCS1-v1_5", privateKey, payloadBytes));
  return `MF-SUP1.${toBase64Url(payloadBytes)}.${toBase64Url(sig)}`;
}

function fakePackageR2({ failGet = false } = {}) {
  const objects = new Map();
  let gets = 0;
  let heads = 0;
  return {
    get getCount() { return gets; },
    get headCount() { return heads; },
    seed(key, bytes, { size = bytes.byteLength, stream = false, httpEtag = null } = {}) {
      const buf = new Uint8Array(bytes);
      const etag = httpEtag || `"${createHash("sha256").update(buf).digest("hex").slice(0, 16)}"`;
      objects.set(key, { bytes: buf, size, stream, httpEtag: etag });
    },
    async get(key, options) {
      gets++;
      if (failGet) throw new Error("simulated r2 failure");
      const entry = objects.get(key);
      if (!entry) return null;
      let slice = entry.bytes;
      if (options && options.range && Number.isSafeInteger(options.range.offset) && Number.isSafeInteger(options.range.length)) {
        slice = entry.bytes.slice(options.range.offset, options.range.offset + options.range.length);
      }
      const body = entry.stream
        ? new ReadableStream({
            start(controller) {
              const mid = Math.floor(slice.byteLength / 2);
              if (mid > 0) controller.enqueue(slice.slice(0, mid));
              controller.enqueue(slice.slice(mid));
              controller.close();
            },
          })
        : new Uint8Array(slice);
      return { body, size: entry.size, httpEtag: entry.httpEtag };
    },
    async head(key) {
      heads++;
      const entry = objects.get(key);
      if (!entry) return null;
      return { size: entry.size, httpEtag: entry.httpEtag };
    },
  };
}

test("built-in production RSA-3072 JWK imports cleanly and rejects untrusted signature with 401", async () => {
  const { privateKey } = await generateTestKeyPair();
  const store = fakePackageR2();
  store.seed("update/v2/packages/1.4.4-beta.1/SHA256SUMS.txt", new TextEncoder().encode("abc  file.zip\n"));
  const handler = createHandler({ imageStore: store, now: () => NOW });
  const foreignToken = await signSupporterToken(privateKey, {
    v: 1,
    app: "myfinder-device-battery",
    nick: "CoffeeFriend",
    badge: "coffee",
    tier: "coffee",
    issued: "2026-12-13",
    key_id: "primary",
  });
  const res = await handler(
    new Request("https://fb.ugnas.cc/update/v2/sponsor/1.4.4-beta.1/SHA256SUMS.txt", {
      headers: { "X-MyFinder-Supporter": foreignToken },
    }),
    ADDRESS,
  );
  assert.equal(res.status, 401);
  assert.deepEqual(await res.json(), { error: "invalid_token" });
  assert.equal(res.headers.get("cache-control"), "no-store");
  assert.equal(res.headers.get("vary"), "X-MyFinder-Supporter, X-MyFinder-Device");
  assert.equal(store.getCount, 0);
});

test("streams signed package files for coffee (>=9.9) and founder tiers with strict headers and HEAD parity", async () => {
  const { privateKey, publicJwk } = await generateTestKeyPair();
  const store = fakePackageR2();
  const zipBytes = Uint8Array.from([0x50, 0x4b, 0x03, 0x04, 1, 2, 3, 4, 5, 6]);
  const sumsBytes = new TextEncoder().encode("0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef  myfinder-device-battery-v1.4.4-beta.1-windows-x64.zip\r\n");
  const sigBytes = Uint8Array.from([0xde, 0xad, 0xbe, 0xef]);

  store.seed("update/v2/packages/1.4.4-beta.1/myfinder-device-battery-v1.4.4-beta.1-windows-x64.zip", zipBytes, { stream: true });
  store.seed("update/v2/packages/1.4.4-beta.1/SHA256SUMS.txt", sumsBytes);
  store.seed("update/v2/packages/1.4.4-beta.1/SHA256SUMS.txt.sig", sigBytes);
  store.seed("update/v2/latest.json", new TextEncoder().encode('{"seq":4}'));

  const handler = createHandler({
    token: "",
    disabled: true,
    imagesDisabled: true,
    updateStore: store,
    supporterPublicJwk: publicJwk,
    now: () => NOW,
  });

  const coffeeToken = await signSupporterToken(privateKey, {
    v: 1,
    app: "myfinder-device-battery",
    nick: "胖子咖啡友",
    badge: "coffee",
    tier: "coffee",
    issued: "2026-12-13",
    key_id: "primary",
  });
  const founderToken = await signSupporterToken(privateKey, {
    v: 1,
    app: "myfinder-device-battery",
    nick: "核心大佬",
    badge: "star",
    tier: "founder",
    issued: "2026-12-13",
    key_id: "primary",
  });

  // Tolerates whitespace/newlines inside header just like client NormalizeTokenInput
  const wrappedCoffee = ` ${coffeeToken.slice(0, 12)} \t ${coffeeToken.slice(12)} `;
  const zipRes = await handler(
    new Request("https://fb.ugnas.cc/update/v2/sponsor/1.4.4-beta.1/myfinder-device-battery-v1.4.4-beta.1-windows-x64.zip", {
      headers: { "X-MyFinder-Supporter": wrappedCoffee },
    }),
    ADDRESS,
  );
  assert.equal(zipRes.status, 200);
  assert.equal(zipRes.headers.get("content-type"), "application/zip");
  assert.equal(zipRes.headers.get("cache-control"), "private, no-store");
  assert.equal(zipRes.headers.get("vary"), "X-MyFinder-Supporter, X-MyFinder-Device");
  assert.equal(zipRes.headers.get("x-content-type-options"), "nosniff");
  assert.equal(zipRes.headers.get("content-length"), String(zipBytes.byteLength));
  assert.equal(
    zipRes.headers.get("content-disposition"),
    'attachment; filename="myfinder-device-battery-v1.4.4-beta.1-windows-x64.zip"',
  );
  assert.deepEqual(new Uint8Array(await zipRes.arrayBuffer()), zipBytes);

  const headRes = await handler(
    new Request("https://fb.ugnas.cc/update/v2/sponsor/1.4.4-beta.1/SHA256SUMS.txt", {
      method: "HEAD",
      headers: { "X-MyFinder-Supporter": founderToken },
    }),
    ADDRESS,
  );
  assert.equal(headRes.status, 200);
  assert.equal(headRes.headers.get("content-type"), "text/plain; charset=utf-8");
  assert.equal(headRes.headers.get("content-disposition"), null);
  assert.equal((await headRes.arrayBuffer()).byteLength, 0);

  const sigRes = await handler(
    new Request("https://fb.ugnas.cc/update/v2/sponsor/1.4.4-beta.1/SHA256SUMS.txt.sig", {
      headers: { "X-MyFinder-Supporter": founderToken },
    }),
    ADDRESS,
  );
  assert.equal(sigRes.status, 200);
  assert.deepEqual(new Uint8Array(await sigRes.arrayBuffer()), sigBytes);

  // Public /update/v2/latest.json route still behaves normally.
  const manifestRes = await handler(new Request("https://fb.ugnas.cc/update/v2/latest.json"), ADDRESS);
  assert.equal(manifestRes.status, 200);
});

test("enforces coffee-or-above gate (403 on supporter <9.9), revocation list, and tampered claims", async () => {
  const { privateKey, publicJwk } = await generateTestKeyPair();
  const store = fakePackageR2();
  store.seed("update/v2/packages/1.4.4/SHA256SUMS.txt", new TextEncoder().encode("abc\n"));

  const basicSupporterToken = await signSupporterToken(privateKey, {
    v: 1,
    app: "myfinder-device-battery",
    nick: "SmallTip",
    badge: "star",
    tier: "supporter",
  });
  const coffeeToken = await signSupporterToken(privateKey, {
    v: 1,
    app: "myfinder-device-battery",
    nick: "RevokedCoffee",
    badge: "coffee",
    tier: "coffee",
  });
  const coffeeHashPrefix = createHash("sha256").update(coffeeToken).digest("hex").slice(0, 12);
  const wrongAppToken = await signSupporterToken(privateKey, {
    v: 1,
    app: "other-app",
    nick: "Coffee",
    tier: "coffee",
  });
  const emptyNickToken = await signSupporterToken(privateKey, {
    v: 1,
    app: "myfinder-device-battery",
    nick: "   ",
    tier: "founder",
  });

  const handler = createHandler({
    updateStore: store,
    supporterPublicJwk: publicJwk,
    supporterRevokedHashes: coffeeHashPrefix,
    now: () => NOW,
  });

  const url = "https://fb.ugnas.cc/update/v2/sponsor/1.4.4/SHA256SUMS.txt";

  const missing = await handler(new Request(url), ADDRESS);
  assert.equal(missing.status, 401);
  assert.deepEqual(await missing.json(), { error: "unauthorized" });

  const tierLow = await handler(new Request(url, { headers: { "X-MyFinder-Supporter": basicSupporterToken } }), ADDRESS);
  assert.equal(tierLow.status, 403);
  assert.deepEqual(await tierLow.json(), { error: "tier_required" });

  const revoked = await handler(new Request(url, { headers: { "X-MyFinder-Supporter": coffeeToken } }), ADDRESS);
  assert.equal(revoked.status, 403);
  assert.deepEqual(await revoked.json(), { error: "revoked" });

  const badApp = await handler(new Request(url, { headers: { "X-MyFinder-Supporter": wrongAppToken } }), ADDRESS);
  assert.equal(badApp.status, 401);

  const badNick = await handler(new Request(url, { headers: { "X-MyFinder-Supporter": emptyNickToken } }), ADDRESS);
  assert.equal(badNick.status, 401);

  // Tamper payload tier without resigning
  const parts = basicSupporterToken.split(".");
  const tamperedPayload = toBase64Url(new TextEncoder().encode(JSON.stringify({
    v: 1, app: "myfinder-device-battery", nick: "SmallTip", tier: "founder",
  })));
  const tampered = `${parts[0]}.${tamperedPayload}.${parts[2]}`;
  const tamperedRes = await handler(new Request(url, { headers: { "X-MyFinder-Supporter": tampered } }), ADDRESS);
  assert.equal(tamperedRes.status, 401);

  assert.equal(store.getCount, 0);
});

test("rejects traversal, wrong filenames/versions, unsupported methods, and differentiates coffee vs founder hourly limits", async () => {
  const { privateKey, publicJwk } = await generateTestKeyPair();
  const store = fakePackageR2();
  store.seed("update/v2/packages/1.4.4/SHA256SUMS.txt", new TextEncoder().encode("ok\n"));

  let clock = NOW;
  const handler = createHandler({
    updateStore: store,
    supporterPublicJwk: publicJwk,
    sponsorCoffeeHourLimit: 1,
    sponsorFounderHourLimit: 2,
    sponsorAddressHourLimit: 5,
    now: () => clock,
  });

  const coffeeToken = await signSupporterToken(privateKey, {
    v: 1, app: "myfinder-device-battery", nick: "CoffeeUser", tier: "coffee",
  });
  const founderToken = await signSupporterToken(privateKey, {
    v: 1, app: "myfinder-device-battery", nick: "FounderUser", tier: "founder",
  });

  for (const badPath of [
    "/update/v2/sponsor/",
    "/update/v2/sponsor/1.4.4",
    "/update/v2/sponsor/1.4.4/",
    "/update/v2/sponsor/../1.4.4/SHA256SUMS.txt",
    "/update/v2/sponsor/1.4.4/%2e%2e/SHA256SUMS.txt",
    "/update/v2/sponsor/1.4.4/latest.json",
    "/update/v2/sponsor/1.4.4/myfinder-device-battery-v1.4.3-windows-x64.zip",
    "/update/v2/sponsor/v1.4.4/SHA256SUMS.txt",
  ]) {
    const res = await handler(
      new Request(`https://fb.ugnas.cc${badPath}`, { headers: { "X-MyFinder-Supporter": founderToken } }),
      ADDRESS,
    );
    assert.equal(res.status, 404, `expected 404 for ${badPath}`);
  }

  const postRes = await handler(
    new Request("https://fb.ugnas.cc/update/v2/sponsor/1.4.4/SHA256SUMS.txt", {
      method: "POST",
      headers: { "X-MyFinder-Supporter": founderToken },
    }),
    ADDRESS,
  );
  assert.equal(postRes.status, 405);
  assert.equal(postRes.headers.get("allow"), "GET, HEAD");

  const validUrl = "https://fb.ugnas.cc/update/v2/sponsor/1.4.4/SHA256SUMS.txt";
  // Coffee limit = 1/hour
  assert.equal((await handler(new Request(validUrl, { headers: { "X-MyFinder-Supporter": coffeeToken } }), ADDRESS)).status, 200);
  const coffeeLimited = await handler(new Request(validUrl, { headers: { "X-MyFinder-Supporter": coffeeToken } }), ADDRESS);
  assert.equal(coffeeLimited.status, 429);
  assert.ok(Number(coffeeLimited.headers.get("retry-after")) > 0);

  // Founder limit = 2/hour (higher quota)
  assert.equal((await handler(new Request(validUrl, { headers: { "X-MyFinder-Supporter": founderToken } }), ADDRESS)).status, 200);
  assert.equal((await handler(new Request(validUrl, { headers: { "X-MyFinder-Supporter": founderToken } }), ADDRESS)).status, 200);
  const founderLimited = await handler(new Request(validUrl, { headers: { "X-MyFinder-Supporter": founderToken } }), ADDRESS);
  assert.equal(founderLimited.status, 429);

  // After 1 hour window passes, quota recovers cleanly
  clock += 60 * 60 * 1000 + 1;
  assert.equal((await handler(new Request(validUrl, { headers: { "X-MyFinder-Supporter": coffeeToken } }), ADDRESS)).status, 200);
});

test("rejects non-canonical base64url trailing bits so revoked/rate-limited tokens cannot be mutated", async () => {
  const { privateKey, publicJwk } = await generateTestKeyPair();
  const store = fakePackageR2();
  store.seed("update/v2/packages/1.4.4/SHA256SUMS.txt", new TextEncoder().encode("abc  file.zip\n"));
  const validToken = await signSupporterToken(privateKey, {
    v: 1, app: "myfinder-device-battery", nick: "CanonCheck", tier: "coffee",
  });
  const tokenHash = createHash("sha256").update(validToken, "utf8").digest("hex");
  const handler = createHandler({
    imageStore: store,
    supporterPublicJwk: publicJwk,
    supporterRevokedHashes: tokenHash,
    now: () => NOW,
  });

  // Canonical token must be rejected as 403 revoked
  const url = "https://fb.ugnas.cc/update/v2/sponsor/1.4.4/SHA256SUMS.txt";
  assert.equal((await handler(new Request(url, { headers: { "X-MyFinder-Supporter": validToken } }), ADDRESS)).status, 403);

  // Flip an unused trailing bit on whichever segment has non-multiple-of-3 byte length
  const parts = validToken.split(".");
  assert.equal(parts.length, 3);
  const alphabet = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_";
  let mutatedSig = parts[2];
  const lastIdx = alphabet.indexOf(mutatedSig[mutatedSig.length - 1]);
  mutatedSig = mutatedSig.slice(0, -1) + alphabet[lastIdx ^ 1];
  const nonCanonicalToken = `${parts[0]}.${parts[1]}.${mutatedSig}`;
  assert.notEqual(nonCanonicalToken, validToken);

  const res = await handler(new Request(url, { headers: { "X-MyFinder-Supporter": nonCanonicalToken } }), ADDRESS);
  assert.equal(res.status, 401);
  assert.deepEqual(await res.json(), { error: "invalid_token" });
  assert.equal(store.getCount, 0);
});

test("supports RFC 7233 single byte Range resume, If-Range ETag guard, and 416", async () => {
  const { privateKey, publicJwk } = await generateTestKeyPair();
  const store = fakePackageR2();
  const payload = Uint8Array.from({ length: 16 }, (_, i) => 0x41 + i);
  const key = "update/v2/packages/2.0.2/myfinder-device-battery-v2.0.2-windows-x64.zip";
  store.seed(key, payload, { stream: true, httpEtag: '"zip-v202-etag"' });

  const handler = createHandler({
    token: "",
    disabled: true,
    imagesDisabled: true,
    updateStore: store,
    supporterPublicJwk: publicJwk,
    now: () => NOW,
  });

  const token = await signSupporterToken(privateKey, {
    v: 1, app: "myfinder-device-battery", nick: "RangeTester", badge: "coffee", tier: "coffee",
  });
  const url = "https://fb.ugnas.cc/update/v2/sponsor/2.0.2/myfinder-device-battery-v2.0.2-windows-x64.zip";

  // 1) Initial full GET advertises Accept-Ranges and ETag
  const full = await handler(new Request(url, { headers: { "X-MyFinder-Supporter": token } }), ADDRESS);
  assert.equal(full.status, 200);
  assert.equal(full.headers.get("accept-ranges"), "bytes");
  assert.equal(full.headers.get("etag"), '"zip-v202-etag"');
  assert.deepEqual(new Uint8Array(await full.arrayBuffer()), payload);

  // 2) Two-part resume stitched together equals full payload
  const part1 = await handler(new Request(url, {
    headers: { "X-MyFinder-Supporter": token, Range: "bytes=0-5" },
  }), ADDRESS);
  assert.equal(part1.status, 206);
  assert.equal(part1.headers.get("content-range"), "bytes 0-5/16");
  assert.equal(part1.headers.get("content-length"), "6");
  assert.equal(part1.headers.get("accept-ranges"), "bytes");
  assert.equal(part1.headers.get("etag"), '"zip-v202-etag"');
  const b1 = new Uint8Array(await part1.arrayBuffer());

  const part2 = await handler(new Request(url, {
    headers: { "X-MyFinder-Supporter": token, Range: "bytes=6-", "If-Range": '"zip-v202-etag"' },
  }), ADDRESS);
  assert.equal(part2.status, 206);
  assert.equal(part2.headers.get("content-range"), "bytes 6-15/16");
  assert.equal(part2.headers.get("content-length"), "10");
  const b2 = new Uint8Array(await part2.arrayBuffer());

  const stitched = new Uint8Array(b1.length + b2.length);
  stitched.set(b1, 0);
  stitched.set(b2, b1.length);
  assert.deepEqual(stitched, payload);

  // 3) Stale If-Range falls back to 200 full payload
  const stale = await handler(new Request(url, {
    headers: { "X-MyFinder-Supporter": token, Range: "bytes=6-", "If-Range": '"old-etag"' },
  }), ADDRESS);
  assert.equal(stale.status, 200);
  assert.equal(stale.headers.get("content-range"), null);
  assert.deepEqual(new Uint8Array(await stale.arrayBuffer()), payload);

  // 4) Unsatisfiable Range returns 416 with bytes */total
  const badRange = await handler(new Request(url, {
    headers: { "X-MyFinder-Supporter": token, Range: "bytes=999-" },
  }), ADDRESS);
  assert.equal(badRange.status, 416);
  assert.equal(badRange.headers.get("content-range"), "bytes */16");
  assert.equal(badRange.headers.get("accept-ranges"), "bytes");
});
