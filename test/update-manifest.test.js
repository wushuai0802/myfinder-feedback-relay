import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { test } from "node:test";
import { createHandler } from "../handler.js";

const NOW = Date.parse("2026-12-10T15:00:00.000Z");
const ADDRESS = "203.0.113.45";

function fakeManifestR2({ failGet = false, failHead = false } = {}) {
  const objects = new Map();
  let gets = 0;
  let heads = 0;
  return {
    objects,
    get getCount() { return gets; },
    get headCount() { return heads; },
    seed(key, bytes, { size = bytes.byteLength, etag = null, stream = false } = {}) {
      const digest = etag || createHash("sha256").update(bytes).digest("hex").slice(0, 16);
      objects.set(key, { bytes: new Uint8Array(bytes), size, etag: digest, stream });
    },
    async get(key) {
      gets++;
      if (failGet) throw new Error("simulated r2 get failure");
      const entry = objects.get(key);
      if (!entry) return null;
      const body = entry.stream
        ? new ReadableStream({
            start(controller) {
              const half = Math.floor(entry.bytes.byteLength / 2);
              if (half > 0) controller.enqueue(entry.bytes.slice(0, half));
              controller.enqueue(entry.bytes.slice(half));
              controller.close();
            },
          })
        : new Uint8Array(entry.bytes);
      return {
        body,
        size: entry.size,
        etag: entry.etag,
        httpEtag: `"${entry.etag}"`,
      };
    },
    async head(key) {
      heads++;
      if (failHead) throw new Error("simulated r2 head failure");
      const entry = objects.get(key);
      if (!entry) return null;
      return {
        size: entry.size,
        etag: entry.etag,
        httpEtag: `"${entry.etag}"`,
      };
    },
  };
}

function fakeEdgeCache() {
  const store = new Map();
  let puts = 0;
  return {
    get putCount() { return puts; },
    async match(req) {
      const hit = store.get(req.url);
      return hit ? hit.clone() : undefined;
    },
    async put(req, res) {
      puts++;
      store.set(req.url, res.clone());
    },
  };
}

test("serves latest.json and latest.json.sig with exact bytes, headers, and HEAD parity", async () => {
  const store = fakeManifestR2();
  const manifestBytes = new TextEncoder().encode(JSON.stringify({ schema: 2, app_id: "myfinder-device-battery", seq: 42 }));
  const sigBytes = Uint8Array.from([0x10, 0x20, 0x30, 0x40, 0xaa, 0xbb]);
  store.seed("update/v2/latest.json", manifestBytes, { stream: true });
  store.seed("update/v2/latest.json.sig", sigBytes);

  const handler = createHandler({
    token: "",
    disabled: true,
    imagesDisabled: true,
    imageStore: store,
    now: () => NOW,
  });

  // Works even when feedback writes & images are disabled and no GitHub token is configured.
  // When latest.signed.json is absent, handler checks the bundle once (negative-cached) and falls back to dual objects.
  const headRes = await handler(new Request("https://fb.ugnas.cc/update/v2/latest.json", { method: "HEAD" }), ADDRESS);
  assert.equal(headRes.status, 200);
  assert.equal(headRes.headers.get("content-type"), "application/json; charset=utf-8");
  assert.equal(headRes.headers.get("cache-control"), "public, max-age=120");
  assert.equal(headRes.headers.get("x-content-type-options"), "nosniff");
  assert.equal(headRes.headers.get("content-security-policy"), "default-src 'none'; sandbox");
  assert.equal(headRes.headers.get("content-length"), String(manifestBytes.byteLength));
  assert.equal((await headRes.arrayBuffer()).byteLength, 0);
  assert.equal(store.headCount, 1);
  assert.equal(store.getCount, 1);

  const getJson = await handler(new Request("https://fb.ugnas.cc/update/v2/latest.json"), ADDRESS);
  assert.equal(getJson.status, 200);
  assert.deepEqual(new Uint8Array(await getJson.arrayBuffer()), manifestBytes);
  assert.equal(store.getCount, 2);

  const getSig = await handler(new Request("https://fb.ugnas.cc/update/v2/latest.json.sig"), ADDRESS);
  assert.equal(getSig.status, 200);
  assert.equal(getSig.headers.get("content-type"), "application/octet-stream");
  assert.deepEqual(new Uint8Array(await getSig.arrayBuffer()), sigBytes);

  // Subsequent GET/HEAD hit in-memory cache without re-reading R2.
  const memJson = await handler(new Request("https://fb.ugnas.cc/update/v2/latest.json"), ADDRESS);
  assert.equal(memJson.status, 200);
  assert.deepEqual(new Uint8Array(await memJson.arrayBuffer()), manifestBytes);
  assert.equal(store.getCount, 3);
});

test("rejects unallowlisted paths and unsupported methods with strict 404/405", async () => {
  const store = fakeManifestR2();
  store.seed("update/v2/latest.json", new TextEncoder().encode("{}"));
  const handler = createHandler({ imageStore: store, now: () => NOW });

  for (const bad of [
    "/update/v2/",
    "/update/v2/LATEST.json",
    "/update/v2/latest.json/",
    "/update/v2/../secrets.json",
    "/update/v2/latest.json%00.txt",
    "/update/v2/other.json",
    "/update/v2/v1.4.3.zip",
  ]) {
    const res = await handler(new Request(`https://fb.ugnas.cc${bad}`), ADDRESS);
    assert.equal(res.status, 404, `expected 404 for ${bad}`);
    const postRes = await handler(new Request(`https://fb.ugnas.cc${bad}`, { method: "POST" }), ADDRESS);
    assert.equal(postRes.status, 404, `expected 404 for POST ${bad}`);
  }

  for (const method of ["POST", "PUT", "DELETE"]) {
    const res = await handler(new Request("https://fb.ugnas.cc/update/v2/latest.json", { method }), ADDRESS);
    assert.equal(res.status, 405);
    assert.equal(res.headers.get("allow"), "GET, HEAD");
  }
  assert.equal(store.getCount, 0);
});

test("evaluates If-None-Match 304 across memory cache, edge cache, and cold R2 read", async () => {
  const store = fakeManifestR2();
  const edge = fakeEdgeCache();
  const jsonBytes = new TextEncoder().encode("{\"seq\":99}");
  store.seed("update/v2/latest.json", jsonBytes, { etag: "manifest-etag-99" });

  let clock = NOW;
  const scheduled = [];
  const handler = createHandler({
    imageStore: store,
    updateCache: edge,
    now: () => clock,
  });
  const ctx = { waitUntil(p) { scheduled.push(p); } };

  // Cold conditional GET returning 304
  const cold304 = await handler(new Request("https://fb.ugnas.cc/update/v2/latest.json", {
    headers: { "If-None-Match": "W/\"manifest-etag-99\"" },
  }), ADDRESS, ctx);
  assert.equal(cold304.status, 304);

  // Warm GET populates both memory cache and edge cache (plus negative 404 cache for absent latest.signed.json)
  const warm200 = await handler(new Request("https://fb.ugnas.cc/update/v2/latest.json"), ADDRESS, ctx);
  assert.equal(warm200.status, 200);
  await Promise.all(scheduled);
  assert.equal(edge.putCount, 2);

  // Memory hit with matching ETag
  const mem304 = await handler(new Request("https://fb.ugnas.cc/update/v2/latest.json", {
    headers: { "If-None-Match": "\"other\", \"manifest-etag-99\"" },
  }), ADDRESS, ctx);
  assert.equal(mem304.status, 304);

  // Advance past 60s memory cache TTL -> falls through to Edge cache and honors If-None-Match
  clock += 61 * 1000;
  const edge304 = await handler(new Request("https://fb.ugnas.cc/update/v2/latest.json", {
    headers: { "If-None-Match": "*" },
  }), ADDRESS, ctx);
  assert.equal(edge304.status, 304);
  const edge200 = await handler(new Request("https://fb.ugnas.cc/update/v2/latest.json"), ADDRESS, ctx);
  assert.equal(edge200.status, 200);
  assert.deepEqual(new Uint8Array(await edge200.arrayBuffer()), jsonBytes);
  // Cold read fetched latest.signed.json (404 cached in edge) + latest.json (200 cached in edge)
  assert.equal(store.getCount, 2);
});

test("caches missing manifest 404 briefly then refreshes after negative TTL", async () => {
  const store = fakeManifestR2();
  let clock = NOW;
  const handler = createHandler({ imageStore: store, now: () => clock });

  const miss1 = await handler(new Request("https://fb.ugnas.cc/update/v2/latest.json"), ADDRESS);
  assert.equal(miss1.status, 404);
  const miss2 = await handler(new Request("https://fb.ugnas.cc/update/v2/latest.json"), ADDRESS);
  assert.equal(miss2.status, 404);
  // 1 miss for latest.signed.json + 1 miss for latest.json (both negative-cached for 30s)
  assert.equal(store.getCount, 2);

  store.seed("update/v2/latest.json", new TextEncoder().encode("{\"seq\":1}"));
  clock += 31 * 1000;
  const hit = await handler(new Request("https://fb.ugnas.cc/update/v2/latest.json"), ADDRESS);
  assert.equal(hit.status, 200);
  assert.equal(store.getCount, 4);
});

test("fails closed on oversized R2 manifest/signature or storage failure without caching failures", async (t) => {
  t.mock.method(console, "error", () => {});
  const oversizedStore = fakeManifestR2();
  const tooBigSig = new Uint8Array(16385);
  oversizedStore.seed("update/v2/latest.json.sig", tooBigSig, { size: 64, stream: true }); // Dishonest small size metadata!
  const handler = createHandler({ imageStore: oversizedStore, now: () => NOW });

  const bigRes = await handler(new Request("https://fb.ugnas.cc/update/v2/latest.json.sig"), ADDRESS);
  assert.equal(bigRes.status, 502);
  assert.equal(bigRes.headers.get("x-content-type-options"), "nosniff");
  assert.deepEqual(await bigRes.json(), { error: "unavailable" });

  // HEAD on oversized metadata returns sanitized 502 with empty body
  oversizedStore.seed("update/v2/latest.json", new Uint8Array(10), { size: 262145 });
  const bigHead = await handler(new Request("https://fb.ugnas.cc/update/v2/latest.json", { method: "HEAD" }), ADDRESS);
  assert.equal(bigHead.status, 502);
  assert.equal(bigHead.headers.get("x-content-type-options"), "nosniff");
  assert.equal((await bigHead.arrayBuffer()).byteLength, 0);

  const brokenStore = fakeManifestR2({ failGet: true });
  const brokenHandler = createHandler({ imageStore: brokenStore, now: () => NOW });
  const errRes = await brokenHandler(new Request("https://fb.ugnas.cc/update/v2/latest.json"), ADDRESS);
  assert.equal(errRes.status, 502);
});

test("enforces independent 60/min rate limit on update manifest reads without consuming feedback quota", async () => {
  const store = fakeManifestR2();
  store.seed("update/v2/latest.json", new TextEncoder().encode("{\"seq\":1}"));
  let clock = NOW;
  const handler = createHandler({ imageStore: store, now: () => clock });

  for (let i = 0; i < 60; i++) {
    const ok = await handler(new Request("https://fb.ugnas.cc/update/v2/latest.json"), ADDRESS);
    assert.equal(ok.status, 200);
  }
  const blocked = await handler(new Request("https://fb.ugnas.cc/update/v2/latest.json"), ADDRESS);
  assert.equal(blocked.status, 429);
  assert.equal(blocked.headers.get("retry-after"), "60");

  // Unrelated /health and separate client IP remain unaffected.
  const other = await handler(new Request("https://fb.ugnas.cc/update/v2/latest.json"), "198.51.100.99");
  assert.equal(other.status, 200);
  const health = await handler(new Request("https://fb.ugnas.cc/health"), ADDRESS);
  assert.equal(health.status, 200);

  clock += 60 * 1000;
  const recovered = await handler(new Request("https://fb.ugnas.cc/update/v2/latest.json"), ADDRESS);
  assert.equal(recovered.status, 200);
});

test("serves latest.signed.json atomically and splits latest.json / latest.json.sig from the same cached bundle", async () => {
  const store = fakeManifestR2();
  const edge = fakeEdgeCache();
  const manifestBytes = new TextEncoder().encode(JSON.stringify({ schema: 2, app_id: "myfinder-device-battery", seq: 77 }));
  const sigBytes = Uint8Array.from([0xde, 0xad, 0xbe, 0xef, 0x01, 0x02, 0x03]);
  const bundleBytes = new TextEncoder().encode(JSON.stringify({
    schema: 1,
    manifest_b64: Buffer.from(manifestBytes).toString("base64"),
    sig_b64: Buffer.from(sigBytes).toString("base64"),
  }));
  store.seed("update/v2/latest.signed.json", bundleBytes, { etag: "bundle-77" });
  // Seed stale legacy objects to prove legacy paths read atomically from latest.signed.json instead.
  store.seed("update/v2/latest.json", new TextEncoder().encode("{\"seq\":1}"), { etag: "stale-1" });
  store.seed("update/v2/latest.json.sig", Uint8Array.from([0x00]), { etag: "stale-s" });

  const scheduled = [];
  const handler = createHandler({
    imageStore: store,
    updateCache: edge,
    now: () => NOW,
  });
  const ctx = { waitUntil(p) { scheduled.push(p); } };

  const resBundle = await handler(new Request("https://fb.ugnas.cc/update/v2/latest.signed.json"), ADDRESS, ctx);
  assert.equal(resBundle.status, 200);
  assert.deepEqual(new Uint8Array(await resBundle.arrayBuffer()), bundleBytes);
  assert.equal(resBundle.headers.get("etag"), "\"bundle-77\"");

  const resJson = await handler(new Request("https://fb.ugnas.cc/update/v2/latest.json"), ADDRESS, ctx);
  assert.equal(resJson.status, 200);
  assert.deepEqual(new Uint8Array(await resJson.arrayBuffer()), manifestBytes);
  assert.equal(resJson.headers.get("etag"), "\"bundle-77-m\"");

  const resSig = await handler(new Request("https://fb.ugnas.cc/update/v2/latest.json.sig"), ADDRESS, ctx);
  assert.equal(resSig.status, 200);
  assert.deepEqual(new Uint8Array(await resSig.arrayBuffer()), sigBytes);
  assert.equal(resSig.headers.get("etag"), "\"bundle-77-s\"");

  const headJson = await handler(new Request("https://fb.ugnas.cc/update/v2/latest.json", { method: "HEAD" }), ADDRESS, ctx);
  assert.equal(headJson.status, 200);
  assert.equal(headJson.headers.get("content-length"), String(manifestBytes.byteLength));
  assert.equal((await headJson.arrayBuffer()).byteLength, 0);

  const res304 = await handler(new Request("https://fb.ugnas.cc/update/v2/latest.json", {
    headers: { "If-None-Match": "\"bundle-77-m\"" },
  }), ADDRESS, ctx);
  assert.equal(res304.status, 304);

  await Promise.all(scheduled);
  // Only ONE R2 get for latest.signed.json served all five requests.
  assert.equal(store.getCount, 1);
  assert.equal(store.headCount, 0);
});
