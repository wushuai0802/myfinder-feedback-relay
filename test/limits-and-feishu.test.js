import assert from "node:assert/strict";
import test from "node:test";
import { createHandler } from "../handler.js";

function mockGithub() {
  const created = [];
  const fetch = async (url, init = {}) => {
    const u = new URL(url);
    if (u.pathname === "/search/issues") {
      return Response.json({ total_count: 25, incomplete_results: false }, { status: 200 });
    }
    if (u.pathname.endsWith("/issues") && init.method === "POST") {
      const body = JSON.parse(init.body);
      created.push(body);
      return Response.json({ number: 1400 + created.length }, { status: 201 });
    }
    return Response.json({}, { status: 404 });
  };
  return { fetch, created };
}

test("expanded rate limits allow >3 per NAT IP and >20 global/hour when configured", async () => {
  const { fetch, created } = mockGithub();
  const handler = createHandler({
    token: "ghp_test_token",
    fetch,
    addressCreateLimit: 10,
    globalHourLimit: 80,
    globalDayLimit: 600,
  });

  // 5 requests from the same NAT/proxy IP succeed (previously blocked at 3) and with total_count=25 (>20)
  for (let i = 0; i < 5; i++) {
    const res = await handler(new Request("https://fb.ugnas.cc/feedback", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        schema: 1,
        category: "device",
        description: `测试同出口IP第 ${i + 1} 位玩家正常提交反馈`,
        diagnostics: null,
        appVersion: "1.4.2-beta.6",
      }),
    }), "203.0.113.88");
    assert.equal(res.status, 201);
  }
  assert.equal(created.length, 5);
});

test("Feishu webhook rejects unauthenticated calls, answers challenge, and parses combined client report", async () => {
  const { fetch, created } = mockGithub();
  const secret = "fs_secret_0123456789abcdef0123456789";
  const handler = createHandler({
    token: "ghp_test_token",
    fetch,
    feishuWebhookSecret: secret,
    globalHourLimit: 80,
    globalDayLimit: 600,
  });

  // 1. Rejects wrong secret
  const denied = await handler(new Request("https://fb.ugnas.cc/feishu/webhook", {
    method: "POST",
    headers: { "Content-Type": "application/json", "X-Feishu-Relay-Secret": "wrong" },
    body: JSON.stringify({ description: "should fail" }),
  }), "198.51.100.2");
  assert.equal(denied.status, 403);

  // 2. Answers url_verification challenge
  const chal = await handler(new Request("https://fb.ugnas.cc/feishu/webhook", {
    method: "POST",
    headers: { "Content-Type": "application/json", "X-Feishu-Relay-Secret": secret },
    body: JSON.stringify({ type: "url_verification", challenge: "abc_challenge_123" }),
  }), "198.51.100.2");
  assert.equal(chal.status, 200);
  assert.deepEqual(await chal.json(), { challenge: "abc_challenge_123" });

  // 3. Parses combined pasted client clipboard report and deduplicates recordId
  const pasted = [
    "类型：设备不识别",
    "描述：",
    "我的迈从鼠标插上 2.4G 接收器没有显示电量",
    "",
    "MyFinder Device Battery 1.4.2-beta.5",
    "Windows 10.0.26100.2605",
    "型号数据包：未使用",
    "",
    "未取得电量的设备",
    "3554:F509 \"MCHOSE Receiver\" FF02:0002",
  ].join("\r\n");

  const ok = await handler(new Request("https://fb.ugnas.cc/feishu/webhook", {
    method: "POST",
    headers: { "Content-Type": "application/json", "X-Feishu-Relay-Secret": secret },
    body: JSON.stringify({
      recordId: "rec_test_0001",
      category: "设备不识别",
      description: pasted,
    }),
  }), "198.51.100.2");
  assert.equal(ok.status, 201);
  assert.equal(created.length, 1);
  assert.match(created[0].title, /^\[程序内反馈\] 设备不识别：我的迈从鼠标/);
  assert.match(created[0].body, /版本 1\.4\.2-beta\.5/);
  assert.match(created[0].body, /3554:F509/);
  assert.deepEqual(created[0].labels, ["in-app-feedback"]);

  // Duplicate recordId returns 200 duplicate without creating a second GitHub issue
  const dup = await handler(new Request("https://fb.ugnas.cc/feishu/webhook", {
    method: "POST",
    headers: { "Content-Type": "application/json", "X-Feishu-Relay-Secret": secret },
    body: JSON.stringify({
      recordId: "rec_test_0001",
      category: "设备不识别",
      description: pasted,
    }),
  }), "198.51.100.2");
  assert.equal(dup.status, 200);
  assert.equal(created.length, 1);
});
