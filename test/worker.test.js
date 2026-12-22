import { test } from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import worker from "../worker.js";

test("Cloudflare entry serves the health endpoint", async () => {
  const reply = await worker.fetch(new Request("https://worker.example/health"), {});
  assert.equal(reply.status, 200);
  assert.deepEqual(await reply.json(), { ok: true });
});

test("Cloudflare entry returns 404 for unknown routes", async () => {
  const reply = await worker.fetch(new Request("https://worker.example/unknown"), {});
  assert.equal(reply.status, 404);
});

function probeRequest() {
  return new Request("https://relay.example/feedback/supplement", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      schema: 1,
      number: 999999,
      replyKey: Buffer.alloc(32).toString("base64url"),
      requestId: randomUUID(),
      description: "fixture relay probe",
      diagnostics: null,
      appVersion: "1.3.11",
    }),
  });
}

test("a reused Worker switches to the rotated GitHub binding", async (t) => {
  const oldBinding = "old-binding-fixture";
  const newBinding = "rotated-binding-fixture";
  const requests = [];
  t.mock.method(console, "error", () => {});
  t.mock.method(globalThis, "fetch", async (url, options) => {
    assert.equal(new URL(url).pathname, "/repos/wushuai0802/myfinder-device-battery/issues/999999");
    assert.equal(options.method, "GET");
    const authorization = new Headers(options.headers).get("Authorization");
    requests.push(authorization);
    return Response.json({}, { status: authorization === `Bearer ${newBinding}` ? 404 : 401 });
  });

  const before = await worker.fetch(probeRequest(), { FEEDBACK_GITHUB_TOKEN: oldBinding });
  assert.equal(before.status, 502);
  const after = await worker.fetch(probeRequest(), { FEEDBACK_GITHUB_TOKEN: newBinding });
  assert.equal(after.status, 403);
  assert.deepEqual(await after.json(), { error: "denied" });
  assert.deepEqual(requests, [`Bearer ${oldBinding}`, `Bearer ${newBinding}`]);
});

test("Cloudflare entry serves /update/v2 manifest via FEEDBACK_IMAGES fallback and UPDATE_MANIFESTS override", async () => {
  const makeBucket = (payloadText) => ({
    async get(key) {
      if (key !== "update/v2/latest.json") return null;
      const bytes = new TextEncoder().encode(payloadText);
      return { body: bytes, size: bytes.byteLength, etag: "w1", httpEtag: "\"w1\"" };
    },
  });
  const sharedEnv = { FEEDBACK_IMAGES: makeBucket("{\"seq\":10}") };
  const res1 = await worker.fetch(new Request("https://fb.ugnas.cc/update/v2/latest.json"), sharedEnv);
  assert.equal(res1.status, 200);
  assert.deepEqual(await res1.json(), { seq: 10 });

  const splitEnv = {
    FEEDBACK_IMAGES: makeBucket("{\"seq\":10}"),
    UPDATE_MANIFESTS: makeBucket("{\"seq\":20}"),
  };
  const res2 = await worker.fetch(new Request("https://fb.ugnas.cc/update/v2/latest.json"), splitEnv);
  assert.equal(res2.status, 200);
  assert.deepEqual(await res2.json(), { seq: 20 });
});

test("Cloudflare Pages proxy forwards /update/v2/ routes to RELAY service and blocks unknown paths", async () => {
  const { onRequest } = await import("../pages/functions/[[path]].js");
  const forwardedUrls = [];
  const makeContext = (url) => ({
    request: new Request(url),
    env: {
      RELAY: {
        async fetch(req) {
          forwardedUrls.push(new URL(req.url).pathname);
          return new Response(
            JSON.stringify({ proxied: new URL(req.url).pathname }),
            { status: 200, headers: { "content-type": "application/json" } },
          );
        },
      },
    },
    async next() {
      return new Response("static-home", { status: 200 });
    },
  });

  const manifestRes = await onRequest(makeContext("https://fb.ugnas.cc/update/v2/latest.json"));
  assert.equal(manifestRes.status, 200);
  assert.deepEqual(await manifestRes.json(), { proxied: "/update/v2/latest.json" });

  const sigRes = await onRequest(makeContext("https://fb.ugnas.cc/update/v2/latest.json.sig"));
  assert.equal(sigRes.status, 200);
  assert.deepEqual(await sigRes.json(), { proxied: "/update/v2/latest.json.sig" });

  const otherUpdateRes = await onRequest(makeContext("https://fb.ugnas.cc/update/v2/other.json"));
  assert.equal(otherUpdateRes.status, 200);
  assert.deepEqual(await otherUpdateRes.json(), { proxied: "/update/v2/other.json" });

  const activateRes = await onRequest(makeContext("https://fb.ugnas.cc/supporter/v1/activate"));
  assert.equal(activateRes.status, 200);
  assert.deepEqual(await activateRes.json(), { proxied: "/supporter/v1/activate" });

  const deactivateRes = await onRequest(makeContext("https://fb.ugnas.cc/supporter/v1/deactivate"));
  assert.equal(deactivateRes.status, 200);
  assert.deepEqual(await deactivateRes.json(), { proxied: "/supporter/v1/deactivate" });

  let forwardedSupporterHeader = null;
  const sponsorRes = await onRequest({
    request: new Request("https://fb.ugnas.cc/update/v2/sponsor/1.4.4-beta.1/SHA256SUMS.txt", {
      headers: { "X-MyFinder-Supporter": "MF-SUP1.test-header" },
    }),
    env: {
      RELAY: {
        async fetch(req) {
          forwardedUrls.push(new URL(req.url).pathname);
          forwardedSupporterHeader = req.headers.get("x-myfinder-supporter");
          return new Response("ok", { status: 200 });
        },
      },
    },
    async next() {
      return new Response("static-home", { status: 200 });
    },
  });
  assert.equal(sponsorRes.status, 200);
  assert.equal(forwardedSupporterHeader, "MF-SUP1.test-header");

  assert.deepEqual(forwardedUrls, [
    "/update/v2/latest.json",
    "/update/v2/latest.json.sig",
    "/update/v2/other.json",
    "/supporter/v1/activate",
    "/supporter/v1/deactivate",
    "/update/v2/sponsor/1.4.4-beta.1/SHA256SUMS.txt",
  ]);

  const unknownRes = await onRequest(makeContext("https://fb.ugnas.cc/unknown"));
  assert.equal(unknownRes.status, 404);
  assert.deepEqual(await unknownRes.json(), { error: "invalid" });
});

test("Cloudflare entry acquires a fresh DurableObjectStub per request without cross-request caching", async () => {
  let getCalls = 0;
  const makeEnv = () => ({
    QQ_BOT_VERIFY_SECRET: "s".repeat(64),
    QQ_VIP_GROUP_ID: "1141321904",
    QQ_VIP_REGISTRY: {
      idFromName(name) { return name; },
      get() {
        getCalls++;
        const callId = getCalls;
        return {
          async fetch() {
            return Response.json({ ok: true, status: 200, items: [{ callId }] });
          },
        };
      },
    },
  });
  const req = () => new Request("https://fb.ugnas.cc/supporter/v1/qq-bot/admin/lookup", {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${"s".repeat(64)}` },
    body: JSON.stringify({ schema: 1, groupId: "1141321904", query: "test" }),
  });
  const r1 = await (await worker.fetch(req(), makeEnv())).json();
  const r2 = await (await worker.fetch(req(), makeEnv())).json();
  assert.equal(getCalls, 2);
  assert.equal(r1.items[0].callId, 1);
  assert.equal(r2.items[0].callId, 2);
});
