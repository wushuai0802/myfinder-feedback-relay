import assert from "node:assert/strict";
import { createHash, randomUUID } from "node:crypto";
import { after, before, mock, test } from "node:test";
import { createHandler } from "../handler.js";
import worker from "../worker.js";

const TOKEN = "test-only-server-secret";
const NOW = Date.parse("2026-11-25T05:00:00.000Z");
const ADDRESS = "198.51.100.77";
const REPLY_KEY = Buffer.alloc(32, 7).toString("base64url");

const PNG_BYTES = Uint8Array.from([
  0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a,
  0x00, 0x00, 0x00, 0x0d, 0x49, 0x48, 0x44, 0x52,
  0x00, 0x00, 0x00, 0x01, 0x00, 0x00, 0x00, 0x01,
]);
const JPEG_BYTES = Uint8Array.from([
  0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46,
  0x49, 0x46, 0x00, 0x01, 0x01, 0x00, 0x00, 0x01,
  0x00, 0x01, 0xff, 0xd9,
]);
const WEBP_BYTES = Uint8Array.from([
  0x52, 0x49, 0x46, 0x46, 0x14, 0x00, 0x00, 0x00,
  0x57, 0x45, 0x42, 0x50, 0x56, 0x50, 0x38, 0x20,
  0x08, 0x00, 0x00, 0x00,
]);

function b64(bytes) {
  return Buffer.from(bytes).toString("base64");
}

function replyHashSync(key) {
  return createHash("sha256").update("myfinder/reply/v1\0" + key).digest("hex");
}

function fakeR2({ failPutOn = 0, failGet = false } = {}) {
  const objects = new Map();
  let puts = 0;
  let imagePuts = 0;
  let gets = 0;
  let heads = 0;
  return {
    objects,
    deleted: [],
    get putCount() { return puts; },
    get getCount() { return gets; },
    get headCount() { return heads; },
    imageKeys() {
      return [...objects.keys()].filter((k) => k.startsWith("img/v1/"));
    },
    async put(key, value, options = {}) {
      puts++;
      if (key.startsWith("img/v1/")) {
        imagePuts++;
        if (failPutOn && imagePuts === failPutOn) throw new Error("simulated r2 put error");
      }
      const existing = objects.get(key);
      if (options.onlyIf) {
        if (options.onlyIf.etagDoesNotMatch === "*" && existing) return null;
        if (options.onlyIf.etagMatches !== undefined && (!existing || existing.etag !== options.onlyIf.etagMatches)) {
          return null;
        }
      }
      const bytes = value instanceof Uint8Array ? new Uint8Array(value) : new Uint8Array(value);
      const etag = createHash("sha256").update(bytes).digest("hex").slice(0, 16);
      objects.set(key, { bytes, options, etag });
      return { key, etag, httpEtag: `"${etag}"`, size: bytes.byteLength };
    },
    async get(key) {
      gets++;
      if (failGet) throw new Error("simulated r2 get error");
      const entry = objects.get(key);
      if (!entry) return null;
      return {
        body: new Uint8Array(entry.bytes),
        size: entry.bytes.byteLength,
        etag: entry.etag,
        httpEtag: `"${entry.etag}"`,
      };
    },
    async head(key) {
      heads++;
      if (failGet) throw new Error("simulated r2 head error");
      const entry = objects.get(key);
      if (!entry) return null;
      return {
        size: entry.bytes.byteLength,
        etag: entry.etag,
        httpEtag: `"${entry.etag}"`,
      };
    },
    async delete(key) {
      this.deleted.push(key);
      objects.delete(key);
    },
  };
}

function fakeEdgeCache() {
  const store = new Map();
  return {
    store,
    async match(request) {
      const hit = store.get(request.url);
      return hit ? hit.clone() : undefined;
    },
    async put(request, response) {
      store.set(request.url, response.clone());
    },
    async delete(request) {
      return store.delete(request.url);
    },
  };
}

function fakeGithub({ issueStatus = 201, commentStatus = 201, issueBody } = {}) {
  const calls = [];
  let searches = 0;
  return {
    calls,
    async fetch(url, init) {
      const parsed = new URL(url);
      calls.push({ url: String(url), ...init });
      if (parsed.pathname === "/search/issues") {
        return Response.json({ total_count: searches++ % 2 === 0 ? 0 : 0 });
      }
      if (init.method === "POST" && parsed.pathname.endsWith("/issues")) {
        if (issueStatus !== 201) return Response.json({ message: "fail" }, { status: issueStatus });
        return Response.json({ number: 88 }, { status: 201 });
      }
      if (init.method === "GET" && parsed.pathname.endsWith("/issues/88")) {
        return Response.json({
          number: 88,
          state: "open",
          locked: false,
          comments: 0,
          labels: [{ name: "in-app-feedback" }],
          body: issueBody ?? `正文\n\n<!-- 程序内反馈凭证摘要，请勿删除下一行 -->\n<!-- myfinder-reply:v1 sha256=${replyHashSync(REPLY_KEY)} -->`,
        });
      }
      if (init.method === "GET" && parsed.pathname.endsWith("/issues/88/comments")) {
        return Response.json([]);
      }
      if (init.method === "POST" && parsed.pathname.endsWith("/issues/88/comments")) {
        if (commentStatus !== 201) return Response.json({ message: "fail" }, { status: commentStatus });
        return Response.json({ id: 901 }, { status: 201 });
      }
      return Response.json({}, { status: 404 });
    },
  };
}

function imagePayload(overrides = {}) {
  return {
    schema: 2,
    category: "ui",
    description: "界面贴边时出现轻微截断，附图如下",
    diagnostics: "os: windows",
    appVersion: "1.4.0-beta.8",
    replyKey: REPLY_KEY,
    images: [{ mime: "image/png", data: b64(PNG_BYTES) }],
    ...overrides,
  };
}

function postJson(path, payload) {
  return new Request("https://relay.invalid" + path, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });
}

before(() => mock.method(globalThis, "fetch", () => {
  throw new Error("Unexpected global fetch");
}));
after(() => mock.restoreAll());

test("POST /feedback/with-images uploads up to 3 images to R2, pins canonical origin, embeds Markdown before replyMarker, and serves GET/HEAD securely", async () => {
  const r2 = fakeR2();
  const github = fakeGithub();
  const handler = createHandler({ token: TOKEN, fetch: github.fetch, now: () => NOW, imageStore: r2, log: () => {} });

  // Even if caller sends an untrusted Host header, generated Markdown URLs MUST use the canonical relay origin.
  const response = await handler(new Request("https://untrusted-host.invalid/feedback/with-images", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(imagePayload({
      images: [
        { mime: "image/png", data: b64(PNG_BYTES) },
        { mime: "image/jpeg", data: b64(JPEG_BYTES) },
        { mime: "image/webp", data: b64(WEBP_BYTES) },
      ],
    })),
  }), ADDRESS);

  assert.equal(response.status, 201);
  assert.deepEqual(await response.json(), {
    number: 88,
    url: "https://github.com/wushuai0802/myfinder-device-battery/issues/88",
    replyAccess: true,
  });
  assert.equal(r2.imageKeys().length, 3);
  const quotaObj = r2.objects.get("meta/quota/2026-11.json");
  assert.ok(quotaObj, "monthly R2 quota ledger must be persisted");
  const quotaData = JSON.parse(new TextDecoder().decode(quotaObj.bytes));
  assert.equal(quotaData.images, 3);
  assert.equal(quotaData.bytes, PNG_BYTES.byteLength + JPEG_BYTES.byteLength + WEBP_BYTES.byteLength);

  const createCall = github.calls.find((c) => c.method === "POST");
  const createdBody = JSON.parse(createCall.body).body;
  assert.match(createdBody, /### 附带图片/);
  assert.ok(!createdBody.includes("untrusted-host.invalid"), "untrusted Host must never appear in issue Markdown");
  const urls = [...createdBody.matchAll(/!\[反馈图片 \d+\]\((https:\/\/myfinder-feedback-relay\.wushuai591459380\.workers\.dev\/images\/v1\/2026-11\/[0-9a-f]{32}\.(?:png|jpg|webp))\)/g)]
    .map((m) => m[1]);
  assert.equal(urls.length, 3);
  assert.ok(urls[0].endsWith(".png"));
  assert.ok(urls[1].endsWith(".jpg"));
  assert.ok(urls[2].endsWith(".webp"));
  // Critical invariant: reply marker MUST remain the very last line of the issue body.
  const lastLine = createdBody.trimEnd().split("\n").at(-1);
  assert.equal(lastLine, `<!-- myfinder-reply:v1 sha256=${replyHashSync(REPLY_KEY)} -->`);

  // Verify GET, ETag 304, and HEAD security headers
  const imgResp = await handler(new Request(urls[0]), ADDRESS);
  assert.equal(imgResp.status, 200);
  assert.equal(imgResp.headers.get("content-type"), "image/png");
  assert.equal(imgResp.headers.get("x-content-type-options"), "nosniff");
  assert.equal(imgResp.headers.get("content-security-policy"), "default-src 'none'; sandbox");
  assert.equal(imgResp.headers.get("cache-control"), "public, max-age=2592000, immutable");
  assert.deepEqual(new Uint8Array(await imgResp.arrayBuffer()), PNG_BYTES);

  const etag = imgResp.headers.get("etag");
  assert.ok(etag);
  const notModified = await handler(new Request(urls[0], { headers: { "If-None-Match": etag } }), ADDRESS);
  assert.equal(notModified.status, 304);

  const headResp = await handler(new Request(urls[1], { method: "HEAD" }), ADDRESS);
  assert.equal(headResp.status, 200);
  assert.equal(headResp.headers.get("content-type"), "image/jpeg");
  assert.equal(await headResp.text(), "");
});

test("POST /feedback/supplement/with-images uploads images and embeds them in supplement comment", async () => {
  const r2 = fakeR2();
  const github = fakeGithub();
  const handler = createHandler({ token: TOKEN, fetch: github.fetch, now: () => NOW, imageStore: r2, imageBaseUrl: "https://relay.invalid", log: () => {} });

  const response = await handler(postJson("/feedback/supplement/with-images", {
    schema: 1,
    number: 88,
    replyKey: REPLY_KEY,
    requestId: randomUUID(),
    description: "补充一张设置页面的截图",
    diagnostics: null,
    appVersion: "1.4.0-beta.8",
    images: [{ mime: "image/jpeg", data: b64(JPEG_BYTES) }],
  }), ADDRESS);

  assert.equal(response.status, 201);
  assert.equal(r2.imageKeys().length, 1);
  const commentCall = github.calls.find((c) => c.method === "POST");
  const commentBody = JSON.parse(commentCall.body).body;
  assert.match(commentBody, /### 附带图片\n\n!\[反馈图片 1\]\(https:\/\/relay\.invalid\/images\/v1\/2026-11\/[0-9a-f]{32}\.jpg\)/);
});

test("invalid image payloads, spoofed magic bytes, SVG, over-count and oversized images are rejected with 400 before R2 or GitHub", async () => {
  const r2 = fakeR2();
  const github = fakeGithub();
  const handler = createHandler({ token: TOKEN, fetch: github.fetch, now: () => NOW, imageStore: r2, log: () => {} });

  const badCases = [
    [], // empty array not allowed on with-images
    Array.from({ length: 4 }, () => ({ mime: "image/png", data: b64(PNG_BYTES) })), // > 3 images
    [{ mime: "image/svg+xml", data: b64(Buffer.from("<svg xmlns='http://www.w3.org/2000/svg'/>")) }], // SVG forbidden
    [{ mime: "image/png", data: b64(JPEG_BYTES) }], // PNG MIME with JPEG magic bytes
    [{ mime: "image/jpeg", data: b64(PNG_BYTES) }], // JPEG MIME with PNG magic bytes
    [{ mime: "image/webp", data: b64(Buffer.from("RIFF1234AVI 12345678")) }], // RIFF non-WEBP
    [{ mime: "image/png", data: b64(PNG_BYTES.slice(0, 8)) }], // < 16 bytes
    [{ mime: "image/png", data: "not valid base64!!!" }], // bad base64
    [{ mime: "image/png", data: b64(PNG_BYTES), extra: 1 }], // extra key
    [{ mime: "image/png", data: b64(new Uint8Array([...PNG_BYTES, ...new Uint8Array(524288)])) }], // > 512 KiB
  ];

  for (const images of badCases) {
    const resp = await handler(postJson("/feedback/with-images", imagePayload({ images })), ADDRESS);
    assert.equal(resp.status, 400);
    assert.deepEqual(await resp.json(), { error: "invalid" });
  }
  assert.equal(r2.objects.size, 0);
  assert.equal(github.calls.length, 0);
});

test("missing R2 binding returns 503 images_unavailable without breaking text-only /feedback", async () => {
  const github = fakeGithub();
  const handler = createHandler({ token: TOKEN, fetch: github.fetch, now: () => NOW, imageStore: null, log: () => {} });

  const withImg = await handler(postJson("/feedback/with-images", imagePayload()), ADDRESS);
  assert.equal(withImg.status, 503);
  assert.deepEqual(await withImg.json(), { error: "images_unavailable" });
  assert.equal(github.calls.length, 0);

  const textOnly = await handler(postJson("/feedback", {
    schema: 1,
    category: "ui",
    description: "纯文字反馈应当不受 R2 缺失影响",
    diagnostics: null,
    appVersion: "1.4.0-beta.8",
  }), ADDRESS);
  assert.equal(textOnly.status, 201);
});

test("definite GitHub 422 rejection and partial R2 put failure roll back uploaded R2 objects", async () => {
  const r2a = fakeR2();
  const github422 = fakeGithub({ issueStatus: 422 });
  const handlerA = createHandler({ token: TOKEN, fetch: github422.fetch, now: () => NOW, imageStore: r2a, log: () => {} });

  const respA = await handlerA(postJson("/feedback/with-images", imagePayload()), ADDRESS);
  assert.equal(respA.status, 502);
  assert.equal(r2a.imageKeys().length, 0);
  assert.equal(r2a.deleted.length, 1);

  const r2b = fakeR2({ failPutOn: 2 });
  const githubOk = fakeGithub();
  const handlerB = createHandler({ token: TOKEN, fetch: githubOk.fetch, now: () => NOW, imageStore: r2b, log: () => {} });

  const respB = await handlerB(postJson("/feedback/with-images", imagePayload({
    images: [
      { mime: "image/png", data: b64(PNG_BYTES) },
      { mime: "image/jpeg", data: b64(JPEG_BYTES) },
    ],
  })), ADDRESS);
  assert.equal(respB.status, 502);
  assert.equal(r2b.imageKeys().length, 0);
  assert.equal(r2b.deleted.length, 1);
  assert.equal(githubOk.calls.filter((c) => c.method === "POST").length, 0);
});

test("GET /images/v1 rejects traversal, uppercase hex, bad extensions and non-GET/HEAD methods", async () => {
  const r2 = fakeR2();
  const handler = createHandler({ token: TOKEN, fetch: fakeGithub().fetch, now: () => NOW, imageStore: r2, log: () => {} });

  for (const badPath of [
    "/images/v1/../secret.png",
    "/images/v1/2026-11/%2e%2e/a.png",
    "/images/v1/2026-13/" + "a".repeat(32) + ".png",
    "/images/v1/2026-11/" + "A".repeat(32) + ".png",
    "/images/v1/2026-11/" + "a".repeat(32) + ".svg",
    "/images/v1/2026-11/" + "a".repeat(31) + ".png",
    "/images/v1/2026-11/" + "a".repeat(32) + ".png", // valid format but missing in R2
  ]) {
    const resp = await handler(new Request("https://relay.invalid" + badPath), ADDRESS);
    assert.equal(resp.status, 404);
  }
  const postImg = await handler(new Request("https://relay.invalid/images/v1/2026-11/" + "a".repeat(32) + ".png", { method: "POST" }), ADDRESS);
  assert.equal(postImg.status, 405);
  assert.equal(postImg.headers.get("allow"), "GET, HEAD");
});

test("Cloudflare worker entry wires FEEDBACK_IMAGES binding dynamically", async () => {
  const r2 = fakeR2();
  const key = "img/v1/2026-11/" + "b".repeat(32) + ".png";
  await r2.put(key, PNG_BYTES);

  const withoutR2 = await worker.fetch(new Request("https://worker.example/images/v1/2026-11/" + "b".repeat(32) + ".png"), {});
  assert.equal(withoutR2.status, 404);

  const withR2 = await worker.fetch(new Request("https://worker.example/images/v1/2026-11/" + "b".repeat(32) + ".png"), {
    FEEDBACK_IMAGES: r2,
  });
  assert.equal(withR2.status, 200);
  assert.deepEqual(new Uint8Array(await withR2.arrayBuffer()), PNG_BYTES);
});

test("R2 free-tier monthly count and byte caps block uploads with 503 images_unavailable before writing to R2", async () => {
  const r2 = fakeR2();
  const github = fakeGithub();
  const handler = createHandler({
    token: TOKEN,
    fetch: github.fetch,
    now: () => NOW,
    imageStore: r2,
    monthlyImageCountLimit: 2,
    monthlyImageBytesLimit: 1024,
    log: () => {},
  });

  // 1st upload: 2 images -> succeeds and hits count limit (2/2)
  const ok = await handler(postJson("/feedback/with-images", imagePayload({
    images: [
      { mime: "image/png", data: b64(PNG_BYTES) },
      { mime: "image/jpeg", data: b64(JPEG_BYTES) },
    ],
  })), ADDRESS);
  assert.equal(ok.status, 201);
  assert.equal(r2.imageKeys().length, 2);

  // 2nd upload: would exceed monthlyImageCountLimit -> rejected with 503 images_unavailable, zero new R2 puts
  const putsBefore = r2.putCount;
  const blocked = await handler(postJson("/feedback/with-images", imagePayload()), "198.51.100.78");
  assert.equal(blocked.status, 503);
  assert.deepEqual(await blocked.json(), { error: "images_unavailable" });
  assert.equal(r2.putCount, putsBefore);
  assert.equal(r2.imageKeys().length, 2);

  // Byte cap check on a fresh store
  const r2Bytes = fakeR2();
  const byteHandler = createHandler({
    token: TOKEN,
    fetch: fakeGithub().fetch,
    now: () => NOW,
    imageStore: r2Bytes,
    monthlyImageCountLimit: 100,
    monthlyImageBytesLimit: PNG_BYTES.byteLength - 1,
    log: () => {},
  });
  const byteBlocked = await byteHandler(postJson("/feedback/with-images", imagePayload()), ADDRESS);
  assert.equal(byteBlocked.status, 503);
  assert.deepEqual(await byteBlocked.json(), { error: "images_unavailable" });
  assert.equal(r2Bytes.putCount, 0);
});

test("corrupt monthly quota ledger fails closed and FEEDBACK_IMAGES_DISABLED kill switch blocks image uploads only", async () => {
  const r2 = fakeR2();
  await r2.put("meta/quota/2026-11.json", new TextEncoder().encode("not-valid-json"));
  const handler = createHandler({ token: TOKEN, fetch: fakeGithub().fetch, now: () => NOW, imageStore: r2, log: () => {} });
  const corruptBlocked = await handler(postJson("/feedback/with-images", imagePayload()), ADDRESS);
  assert.equal(corruptBlocked.status, 503);
  assert.deepEqual(await corruptBlocked.json(), { error: "images_unavailable" });
  assert.equal(r2.imageKeys().length, 0);

  // Kill switch via worker env FEEDBACK_IMAGES_DISABLED=1
  const r2Clean = fakeR2();
  const disabledResp = await worker.fetch(postJson("/feedback/with-images", imagePayload()), {
    FEEDBACK_GITHUB_TOKEN: TOKEN,
    FEEDBACK_IMAGES: r2Clean,
    FEEDBACK_IMAGES_DISABLED: "1",
  });
  assert.equal(disabledResp.status, 503);
  assert.deepEqual(await disabledResp.json(), { error: "images_unavailable" });
  assert.equal(r2Clean.putCount, 0);
});

test("edge cache eliminates repeat R2 Class B reads, caches 404s, and origin read budget enforces hard cap", async () => {
  const r2 = fakeR2();
  const cache = fakeEdgeCache();
  const suffix = "2026-11/" + "c".repeat(32) + ".png";
  await r2.put("img/v1/" + suffix, PNG_BYTES);
  const pending = [];
  const waitUntil = (p) => pending.push(p);

  const handler = createHandler({
    token: TOKEN,
    fetch: fakeGithub().fetch,
    now: () => NOW,
    imageStore: r2,
    imageCache: cache,
    imageOriginReadsPerMin: 2,
    imageOriginReadsPerDay: 2,
    log: () => {},
  });

  // First GET misses cache -> 1 R2 get, populates edge cache
  const r1 = await handler(new Request("https://relay.invalid/images/v1/" + suffix), ADDRESS, { waitUntil });
  assert.equal(r1.status, 200);
  await Promise.all(pending.splice(0));
  assert.equal(r2.getCount, 1);

  // Second GET & HEAD hit edge cache -> 0 extra R2 reads!
  const r2Hit = await handler(new Request("https://relay.invalid/images/v1/" + suffix), "198.51.100.80", { waitUntil });
  assert.equal(r2Hit.status, 200);
  assert.deepEqual(new Uint8Array(await r2Hit.arrayBuffer()), PNG_BYTES);
  const headHit = await handler(new Request("https://relay.invalid/images/v1/" + suffix, { method: "HEAD" }), "198.51.100.81", { waitUntil });
  assert.equal(headHit.status, 200);
  assert.equal(r2.getCount, 1);
  assert.equal(r2.headCount, 0);

  // Missing image: 1st miss hits R2 (origin read 2/2) and negative-caches 404
  const missingSuffix = "2026-11/" + "d".repeat(32) + ".png";
  const miss1 = await handler(new Request("https://relay.invalid/images/v1/" + missingSuffix), "198.51.100.82", { waitUntil });
  assert.equal(miss1.status, 404);
  await Promise.all(pending.splice(0));
  assert.equal(r2.getCount, 2);

  // 2nd miss hits 404 negative cache -> 0 R2 reads
  const miss2 = await handler(new Request("https://relay.invalid/images/v1/" + missingSuffix), "198.51.100.83", { waitUntil });
  assert.equal(miss2.status, 404);
  assert.equal(r2.getCount, 2);

  // 3rd uncached object exceeds imageOriginReadsPerMin/Day (2/2) -> 429 before touching R2
  const anotherSuffix = "2026-11/" + "e".repeat(32) + ".png";
  const limitedResp = await handler(new Request("https://relay.invalid/images/v1/" + anotherSuffix), "198.51.100.84", { waitUntil });
  assert.equal(limitedResp.status, 429);
  assert.equal(r2.getCount, 2);
});

test("concurrent image uploads use R2 conditional PUT CAS without losing quota counts and memory cache works without Edge Cache", async () => {
  const r2 = fakeR2();
  const github = fakeGithub();
  const handler = createHandler({
    token: TOKEN,
    fetch: github.fetch,
    now: () => NOW,
    imageStore: r2,
    imageCache: null,
    monthlyImageCountLimit: 2,
    log: () => {},
  });

  // Launch 3 concurrent uploads of 1 image each when monthly cap is 2:
  // exactly 2 must succeed and 1 must be blocked with 503 images_unavailable.
  const results = await Promise.all([
    handler(postJson("/feedback/with-images", imagePayload()), "198.51.100.91"),
    handler(postJson("/feedback/with-images", imagePayload()), "198.51.100.92"),
    handler(postJson("/feedback/with-images", imagePayload()), "198.51.100.93"),
  ]);
  const statuses = results.map((r) => r.status).sort();
  assert.deepEqual(statuses, [201, 201, 503]);
  assert.equal(r2.imageKeys().length, 2);
  const ledger = JSON.parse(new TextDecoder().decode(r2.objects.get("meta/quota/2026-11.json").bytes));
  assert.equal(ledger.images, 2);
  assert.equal(ledger.bytes, PNG_BYTES.byteLength * 2);

  // Without Edge Cache (*.workers.dev fallback), bounded memory cache avoids repeat R2 reads for 200 and 404.
  const suffix = r2.imageKeys()[0].slice("img/v1/".length);
  const getsBefore = r2.getCount;
  const g1 = await handler(new Request("https://relay.invalid/images/v1/" + suffix), "198.51.100.94");
  assert.equal(g1.status, 200);
  const g2 = await handler(new Request("https://relay.invalid/images/v1/" + suffix), "198.51.100.95");
  assert.equal(g2.status, 200);
  const h1 = await handler(new Request("https://relay.invalid/images/v1/" + suffix, { method: "HEAD" }), "198.51.100.96");
  assert.equal(h1.status, 200);
  assert.equal(r2.getCount, getsBefore + 1);
  assert.equal(r2.headCount, 0);

  const missing = "2026-11/" + "f".repeat(32) + ".png";
  const m1 = await handler(new Request("https://relay.invalid/images/v1/" + missing), "198.51.100.97");
  const m2 = await handler(new Request("https://relay.invalid/images/v1/" + missing), "198.51.100.98");
  assert.equal(m1.status, 404);
  assert.equal(m2.status, 404);
  assert.equal(r2.getCount, getsBefore + 2);
});

test("POST /supporter/v1/admin/image-purge clears R2, memory cache, and edge cache behind Bearer auth", async () => {
  const secret = "test-qq-bot-verify-secret-123456";
  const r2 = fakeR2();
  const cache = fakeEdgeCache();
  const suffix = "2026-12/" + "1".repeat(32) + ".png";
  await r2.put("img/v1/" + suffix, PNG_BYTES);
  const pending = [];
  const waitUntil = (p) => pending.push(p);

  const handler = createHandler({
    token: TOKEN,
    fetch: fakeGithub().fetch,
    now: () => NOW,
    imageStore: r2,
    imageCache: cache,
    qqBotVerifySecret: secret,
    log: () => {},
  });

  // Prime both memCache and edgeCache
  const primed = await handler(new Request("https://relay.invalid/images/v1/" + suffix), ADDRESS, { waitUntil });
  assert.equal(primed.status, 200);
  await Promise.all(pending.splice(0));
  assert.equal(cache.store.size, 1);

  // Missing / wrong auth -> 403
  const noAuth = await handler(new Request("https://relay.invalid/supporter/v1/admin/image-purge", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ paths: [suffix] }),
  }), ADDRESS);
  assert.equal(noAuth.status, 403);

  const wrongAuth = await handler(new Request("https://relay.invalid/supporter/v1/admin/image-purge", {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: "Bearer wrong-secret-123456" },
    body: JSON.stringify({ paths: [suffix] }),
  }), ADDRESS);
  assert.equal(wrongAuth.status, 403);

  // Traversal path -> 400
  const badPath = await handler(new Request("https://relay.invalid/supporter/v1/admin/image-purge", {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${secret}` },
    body: JSON.stringify({ paths: ["../secret.png"] }),
  }), ADDRESS);
  assert.equal(badPath.status, 400);

  // Valid purge clears R2, memCache, and edgeCache
  const purgedResp = await handler(new Request("https://relay.invalid/supporter/v1/admin/image-purge", {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${secret}` },
    body: JSON.stringify({ paths: ["/images/v1/" + suffix] }),
  }), ADDRESS, { waitUntil });
  assert.equal(purgedResp.status, 200);
  const purgedJson = await purgedResp.json();
  assert.equal(purgedJson.ok, true);
  assert.equal(purgedJson.purged.length, 1);
  assert.deepEqual(purgedJson.purged[0], { path: suffix, r2Deleted: true, memDeleted: true, edgeDeleted: true });
  assert.equal(r2.imageKeys().length, 0);
  assert.equal(cache.store.size, 0);

  // Subsequent GET returns 404 immediately
  const after = await handler(new Request("https://relay.invalid/images/v1/" + suffix), ADDRESS, { waitUntil });
  assert.equal(after.status, 404);
});
