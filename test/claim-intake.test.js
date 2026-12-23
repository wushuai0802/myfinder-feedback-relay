import assert from "node:assert/strict";
import test from "node:test";
import { createHandler } from "../handler.js";

const VALID_PNG = new Uint8Array([
  0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a,
  0x00, 0x00, 0x00, 0x0d, 0x49, 0x48, 0x44, 0x52,
  0x00, 0x00, 0x00, 0x01, 0x00, 0x00, 0x00, 0x01,
  0x08, 0x06, 0x00, 0x00, 0x00, 0x1f, 0x15, 0xc4, 0x89,
]);

function toBase64(bytes) {
  return Buffer.from(bytes).toString("base64");
}

function createMemoryR2() {
  const objects = new Map();
  let seq = 0;
  return {
    objects,
    async get(key) {
      const rec = objects.get(key);
      if (!rec) return null;
      return {
        etag: rec.etag,
        httpMetadata: rec.httpMetadata,
        size: rec.bytes.byteLength,
        async text() { return new TextDecoder().decode(rec.bytes); },
        async json() { return JSON.parse(new TextDecoder().decode(rec.bytes)); },
        async arrayBuffer() { return rec.bytes.slice().buffer; },
      };
    },
    async put(key, data, options = {}) {
      if (options.onlyIf && options.onlyIf.etagDoesNotExist && objects.has(key)) return null;
      if (options.onlyIf && options.onlyIf.etagMatches && objects.get(key)?.etag !== options.onlyIf.etagMatches) return null;
      const bytes = data instanceof Uint8Array
        ? data.slice()
        : (typeof data === "string" ? new TextEncoder().encode(data) : new Uint8Array(data));
      const etag = `etag-${++seq}`;
      objects.set(key, { bytes, etag, httpMetadata: options.httpMetadata || {} });
      return { etag, key };
    },
    async delete(key) {
      objects.delete(key);
    },
  };
}

function createGithubMock() {
  const issues = new Map();
  const comments = new Map();
  let nextIssue = 4000;
  let nextComment = 90000;
  const fetch = async (url, init = {}) => {
    const u = new URL(url);
    const method = (init.method || "GET").toUpperCase();
    if (u.pathname === "/search/issues") {
      return Response.json({ total_count: 0, incomplete_results: false }, { status: 200 });
    }
    if (u.pathname.endsWith("/issues") && method === "POST") {
      const body = JSON.parse(init.body);
      const num = ++nextIssue;
      const rec = {
        number: num,
        title: body.title,
        body: body.body,
        labels: body.labels || [],
        state: "open",
        locked: false,
        comments: 0,
      };
      issues.set(num, rec);
      comments.set(num, []);
      return Response.json(rec, { status: 201 });
    }
    const issMatch = /^\/repos\/[^/]+\/[^/]+\/issues\/(\d+)$/.exec(u.pathname);
    if (issMatch && method === "GET") {
      const rec = issues.get(Number(issMatch[1]));
      return rec ? Response.json(rec, { status: 200 }) : Response.json({}, { status: 404 });
    }
    const cmtMatch = /^\/repos\/[^/]+\/[^/]+\/issues\/(\d+)\/comments$/.exec(u.pathname);
    if (cmtMatch) {
      const num = Number(cmtMatch[1]);
      if (!issues.has(num)) return Response.json({}, { status: 404 });
      if (method === "GET") {
        return Response.json(comments.get(num) || [], { status: 200 });
      }
      if (method === "POST") {
        const body = JSON.parse(init.body);
        const c = {
          id: ++nextComment,
          user: { id: 12345 },
          body: body.body,
          created_at: new Date().toISOString(),
        };
        comments.get(num).push(c);
        issues.get(num).comments++;
        return Response.json(c, { status: 201 });
      }
    }
    if (u.pathname === "/user") {
      return Response.json({ id: 12345, login: "maintainer" }, { status: 200 });
    }
    return Response.json({}, { status: 404 });
  };
  return { fetch, issues, comments };
}

const VALID_REPLY_KEY = Buffer.alloc(32, 0x42).toString("base64url");
const SECRET = "qqbot_verify_secret_0123456789abcdef";

test("public feedback, supplement, and feishu redact leaked tokens without mangling short mentions", async () => {
  const gh = createGithubMock();
  const r2 = createMemoryR2();
  const handler = createHandler({
    token: "ghp_test_token",
    fetch: gh.fetch,
    imageStore: r2,
    feishuWebhookSecret: "fs_secret_0123456789abcdef0123456789",
    qqBotVerifySecret: SECRET,
  });

  const fakeSup = "MF-SUP1.abcdef123456.ghijkl789012";
  const fakeQq = "MFQQ-ABCD2345";
  const fake2fa = "MF2F-S0123456789-ABCDEF23";
  const desc = `口令报错：${fakeSup}，还有 ${fakeQq} 和 ${fake2fa}，顺便提一下 MFQQ- 开头和 MF-SUP1. 前缀`;

  const res = await handler(new Request("https://fb.ugnas.cc/feedback", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      schema: 2,
      category: "other",
      description: desc,
      diagnostics: `diag ${fakeSup} ${fakeQq} ${fake2fa}`,
      appVersion: "2.0.4",
      replyKey: VALID_REPLY_KEY,
    }),
  }), "203.0.113.10");
  assert.equal(res.status, 201);
  const { number } = await res.json();
  const issue = gh.issues.get(number);
  assert.equal(issue.title.includes(fakeSup), false);
  assert.equal(issue.body.includes(fakeSup), false);
  assert.equal(issue.body.includes(fakeQq), false);
  assert.equal(issue.body.includes(fake2fa), false);
  assert.match(issue.body, /\[已自动脱敏:MF-SUP1\]/);
  assert.match(issue.body, /\[已自动脱敏:MFQQ\]/);
  assert.match(issue.body, /\[已自动脱敏:MF2F\]/);
  assert.match(issue.body, /MFQQ- 开头/);
  assert.match(issue.body, /MF-SUP1\. 前缀/);

  // Supplement also redacts
  const supRes = await handler(new Request("https://fb.ugnas.cc/feedback/supplement", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      schema: 1,
      number,
      replyKey: VALID_REPLY_KEY,
      requestId: "11111111-1111-4111-8111-111111111111",
      description: `补充 ${fakeSup} ${fakeQq} ${fake2fa}`,
      diagnostics: `sdiag ${fake2fa}`,
      appVersion: "2.0.4",
    }),
  }), "203.0.113.10");
  assert.equal(supRes.status, 201);
  const cmt = gh.comments.get(number)[0];
  assert.equal(cmt.body.includes(fakeSup), false);
  assert.equal(cmt.body.includes(fakeQq), false);
  assert.equal(cmt.body.includes(fake2fa), false);

  // Feishu webhook also redacts
  const fsRes = await handler(new Request("https://fb.ugnas.cc/feishu/webhook", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "X-Feishu-Relay-Secret": "fs_secret_0123456789abcdef0123456789",
    },
    body: JSON.stringify({
      recordId: "rec_redact_1",
      category: "其他",
      description: `飞书误贴 ${fakeSup} ${fakeQq} ${fake2fa}`,
      diagnostics: `fdiag ${fakeSup}`,
      appVersion: "2.0.4",
    }),
  }), "203.0.113.11");
  assert.equal(fsRes.status, 201);
  const fsData = await fsRes.json();
  const fsIssue = gh.issues.get(fsData.number);
  assert.equal(fsIssue.body.includes(fakeSup), false);
  assert.equal(fsIssue.body.includes(fakeQq), false);
  assert.equal(fsIssue.body.includes(fake2fa), false);
});

test("supporter claim intake stores PII and screenshots privately and serves authenticated endpoints", async () => {
  const gh = createGithubMock();
  const r2 = createMemoryR2();
  const handler = createHandler({
    token: "ghp_test_token",
    fetch: gh.fetch,
    imageStore: r2,
    qqBotVerifySecret: SECRET,
  });

  const claimDesc = [
    "[赞赏感谢码登记][MF-4321]",
    "昵称：测试玩家小明",
    "付款微信名：SecretPayerWx",
    "渠道：微信",
    "赞赏金额：19.9 元",
    "暗号：MF-4321",
    "付款时间：2026-12-23 12:30",
    "版本：2.0.4",
  ].join("\n");

  const res = await handler(new Request("https://fb.ugnas.cc/feedback/with-images", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      schema: 2,
      category: "other",
      description: claimDesc,
      diagnostics: null,
      appVersion: "2.0.4",
      replyKey: VALID_REPLY_KEY,
      images: [{ mime: "image/png", data: toBase64(VALID_PNG) }],
    }),
  }), "203.0.113.20");
  assert.equal(res.status, 201);
  const { number } = await res.json();
  const issue = gh.issues.get(number);

  // Public issue must contain ZERO PII or public image URL, while preserving claim & reply marker
  assert.equal(issue.title, "[程序内反馈] 其他：[赞赏感谢码登记][MF-4321]");
  assert.equal(issue.body.includes("SecretPayerWx"), false);
  assert.equal(issue.body.includes("测试玩家小明"), false);
  assert.equal(issue.body.includes("19.9"), false);
  assert.equal(issue.body.includes("2026-12-23 12:30"), false);
  assert.equal(issue.body.includes("/images/v1/"), false);
  assert.match(issue.body, /<!-- myfinder-claim-private:v1 claim=MF-4321 -->/);
  assert.match(issue.body, /<!-- myfinder-reply:v1 sha256=[0-9a-f]{64} -->/);

  // No public img/v1/ object was written
  const publicKeys = [...r2.objects.keys()].filter((k) => k.startsWith("img/v1/"));
  assert.equal(publicKeys.length, 0);

  // Unauthenticated / wrong method / wrong bearer rejected
  const noAuth = await handler(new Request(`https://fb.ugnas.cc/supporter/v1/claim-intake/${number}`), "203.0.113.21");
  assert.equal(noAuth.status, 403);
  const badMethod = await handler(new Request(`https://fb.ugnas.cc/supporter/v1/claim-intake/${number}`, {
    method: "POST",
    headers: { Authorization: `Bearer ${SECRET}` },
  }), "203.0.113.21");
  assert.equal(badMethod.status, 405);
  const missing = await handler(new Request("https://fb.ugnas.cc/supporter/v1/claim-intake/999999", {
    headers: { Authorization: `Bearer ${SECRET}` },
  }), "203.0.113.21");
  assert.equal(missing.status, 404);

  // Authenticated GET returns full private intake without exposing internal R2 key
  const ok = await handler(new Request(`https://fb.ugnas.cc/supporter/v1/claim-intake/${number}`, {
    headers: { Authorization: `Bearer ${SECRET}` },
  }), "203.0.113.21");
  assert.equal(ok.status, 200);
  const intake = await ok.json();
  assert.equal(intake.claim, "MF-4321");
  assert.match(intake.description, /SecretPayerWx/);
  assert.equal(intake.images.length, 1);
  assert.equal("key" in intake.images[0], false);

  // Private image endpoint works with bearer and rejects public /images/v1/
  const imgId = intake.images[0].id;
  const imgNoAuth = await handler(new Request(`https://fb.ugnas.cc/supporter/v1/claim-intake/${number}/image/${imgId}`), "203.0.113.21");
  assert.equal(imgNoAuth.status, 403);
  const imgOk = await handler(new Request(`https://fb.ugnas.cc/supporter/v1/claim-intake/${number}/image/${imgId}`, {
    headers: { Authorization: `Bearer ${SECRET}` },
  }), "203.0.113.21");
  assert.equal(imgOk.status, 200);
  assert.equal(imgOk.headers.get("content-type"), "image/png");
  assert.equal(imgOk.headers.get("cache-control"), "no-store");
  assert.deepEqual(new Uint8Array(await imgOk.arrayBuffer()), VALID_PNG);

  // Private claim supplement stays private
  const supRes = await handler(new Request("https://fb.ugnas.cc/feedback/supplement/with-images", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      schema: 1,
      number,
      replyKey: VALID_REPLY_KEY,
      requestId: "22222222-2222-4222-8222-222222222222",
      description: "补充截图 尾号 8899 SecretSupplementNote",
      diagnostics: null,
      appVersion: "2.0.4",
      images: [{ mime: "image/png", data: toBase64(VALID_PNG) }],
    }),
  }), "203.0.113.20");
  assert.equal(supRes.status, 201);
  const pubCmt = gh.comments.get(number)[0];
  assert.equal(pubCmt.body.includes("SecretSupplementNote"), false);
  assert.equal(pubCmt.body.includes("/images/v1/"), false);
  assert.match(pubCmt.body, /<!-- myfinder-claim-private-supplement:v1 request=22222222-2222-4222-8222-222222222222 images=1 -->/);

  const intakeAfter = await (await handler(new Request(`https://fb.ugnas.cc/supporter/v1/claim-intake/${number}`, {
    headers: { Authorization: `Bearer ${SECRET}` },
  }), "203.0.113.21")).json();
  assert.equal(intakeAfter.supplements.length, 1);
  assert.match(intakeAfter.supplements[0].description, /SecretSupplementNote/);
  assert.equal(intakeAfter.supplements[0].images.length, 1);
});

test("supporter claim intake fails closed with 503 when private store is unavailable", async () => {
  const gh = createGithubMock();
  const handler = createHandler({
    token: "ghp_test_token",
    fetch: gh.fetch,
  });
  const res = await handler(new Request("https://fb.ugnas.cc/feedback", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      schema: 2,
      category: "other",
      description: "[赞赏感谢码登记][MF-9999]\n付款微信名：MustNotLeak\n赞赏金额：9.9",
      diagnostics: null,
      appVersion: "2.0.4",
      replyKey: VALID_REPLY_KEY,
    }),
  }), "203.0.113.30");
  assert.equal(res.status, 503);
  assert.equal(gh.issues.size, 0);
});

test("supporter upgrade claim routes privately with upgrade title and hides old QQ", async () => {
  const gh = createGithubMock();
  const r2 = createMemoryR2();
  const handler = createHandler({
    token: "ghp_test_token",
    fetch: gh.fetch,
    imageStore: r2,
    qqBotVerifySecret: SECRET,
  });

  const upgradeDesc = [
    "[赞赏升档登记][MF-7777]",
    "登记类型：补差价升档",
    "原档位：咖啡支持者",
    "原绑定QQ：459123422",
    "昵称：升级测试用户",
    "付款微信名：UpgradePayerWx",
    "渠道：微信",
    "赞赏金额：¥10",
    "暗号：MF-7777",
    "付款时间：2026-12-23 15:40",
    "版本：2.0.5",
  ].join("\n");

  const res = await handler(new Request("https://fb.ugnas.cc/feedback", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      schema: 2,
      category: "other",
      description: upgradeDesc,
      diagnostics: null,
      appVersion: "2.0.5",
      replyKey: VALID_REPLY_KEY,
    }),
  }), "203.0.113.40");
  assert.equal(res.status, 201);
  const { number } = await res.json();
  const issue = gh.issues.get(number);
  assert.equal(issue.title, "[程序内反馈] 其他：[赞赏升档登记][MF-7777]");
  assert.equal(issue.body.includes("459123422"), false);
  assert.equal(issue.body.includes("原绑定QQ"), false);
  assert.equal(issue.body.includes("UpgradePayerWx"), false);
  assert.equal(issue.body.includes("¥10"), false);
  assert.match(issue.body, /<!-- myfinder-claim-private:v1 claim=MF-7777 -->/);

  const intake = await (await handler(new Request(`https://fb.ugnas.cc/supporter/v1/claim-intake/${number}`, {
    headers: { Authorization: `Bearer ${SECRET}` },
  }), "203.0.113.41")).json();
  assert.equal(intake.claim, "MF-7777");
  assert.match(intake.description, /原档位：咖啡支持者/);
  assert.match(intake.description, /原绑定QQ：459123422/);

  // Supplement on private upgrade issue must also stay private
  const supRes = await handler(new Request("https://fb.ugnas.cc/feedback/supplement", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      schema: 1,
      number,
      replyKey: VALID_REPLY_KEY,
      requestId: "33333333-3333-4333-8333-333333333333",
      description: "升档补充 459123422",
      diagnostics: null,
      appVersion: "2.0.5",
    }),
  }), "203.0.113.40");
  assert.equal(supRes.status, 201);
  const pubCmt = gh.comments.get(number)[0];
  assert.equal(pubCmt.body.includes("459123422"), false);
  assert.match(pubCmt.body, /<!-- myfinder-claim-private-supplement:v1 request=33333333-3333-4333-8333-333333333333 images=0 -->/);
});
