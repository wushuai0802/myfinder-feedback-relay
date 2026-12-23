import assert from "node:assert/strict";
import { createHash, webcrypto } from "node:crypto";
import { test } from "node:test";
import { createHandler } from "../handler.js";
import {
  createInMemoryQqVipStore,
  maskJoinCode,
  maskQq,
  QQ_JOIN_CODE_RE,
  resolveEntitlementId,
} from "../qq_vip_logic.js";

const BASE_NOW = Date.parse("2026-12-22T12:00:00.000Z");
const ADDRESS = "203.0.113.25";
const BOT_SECRET = "a".repeat(64);
const GROUP_ID = "1141321904";
const DEV_1 = "1".repeat(64);
const DEV_2 = "2".repeat(64);

function toBase64Url(bytes) {
  return Buffer.from(bytes).toString("base64").replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/g, "");
}

function sha256Hex(text) {
  return createHash("sha256").update(text).digest("hex");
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
    publicJwk: await webcrypto.subtle.exportKey("jwk", pair.publicKey),
  };
}

async function signSupporterToken(privateKey, payloadObj) {
  const payloadBytes = new TextEncoder().encode(JSON.stringify(payloadObj));
  const sig = new Uint8Array(await webcrypto.subtle.sign("RSASSA-PKCS1-v1_5", privateKey, payloadBytes));
  return `MF-SUP1.${toBase64Url(payloadBytes)}.${toBase64Url(sig)}`;
}

function fakeR2() {
  const objects = new Map();
  let seq = 0;
  return {
    seedJson(key, obj) {
      const buf = new TextEncoder().encode(JSON.stringify(obj));
      objects.set(key, { bytes: buf, size: buf.byteLength, etag: `e${++seq}`, httpEtag: `"${seq}"` });
    },
    async put(key, value) {
      const buf = value instanceof Uint8Array ? value : new TextEncoder().encode(String(value));
      objects.set(key, { bytes: new Uint8Array(buf), size: buf.byteLength, etag: `e${++seq}`, httpEtag: `"${seq}"` });
      return { key };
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
  };
}

function postJson(url, body, headers = {}) {
  return new Request(url, {
    method: "POST",
    headers: { "Content-Type": "application/json", ...headers },
    body: JSON.stringify(body),
  });
}

test("qq-vip helpers mask QQ and join code cleanly", () => {
  assert.equal(maskQq("591459380"), "591****80");
  assert.equal(maskQq("12345"), "12**5");
  assert.equal(maskJoinCode("MFQQ-ABCDEFGHJK"), "MFQQ-ABCD******");
  assert.equal(resolveEntitlementId({ tokenId: "sup-abc", tokenHash: "deadbeef" }), "jti:sup-abc");
  assert.equal(resolveEntitlementId({ tokenId: "", tokenHash: "ABCDEF" }), "sha:abcdef");
});

test("qq-vip allows all supporter tiers, enforces device binding, single-QQ lock, code superseding, rejoin, reserve/commit/release, and bot auth", async () => {
  let clock = BASE_NOW;
  const primary = await generateRsaPair();
  const sub2026 = await generateRsaPair();
  const r2 = fakeR2();
  const store = createInMemoryQqVipStore({ now: () => clock });

  const revokedTok = await signSupporterToken(sub2026.privateKey, {
    v: 1, app: "myfinder-device-battery", nick: "已吊销用户", tier: "founder", key_id: "supporter-2026", jti: "sup-revoked",
  });

  const handler = createHandler({
    updateStore: r2,
    now: () => clock,
    supporterPublicJwk: primary.publicJwk,
    supporterSubPublicJwks: { "supporter-2026": sub2026.publicJwk },
    supporterRevokedHashes: sha256Hex(revokedTok),
    qqVipStore: store,
    qqBotVerifySecret: BOT_SECRET,
    qqVipGroupId: GROUP_ID,
    qqVipGroupName: "my finder VIP",
    qqVipCodeTtlSeconds: 1800,
  });

  const supTok = await signSupporterToken(sub2026.privateKey, {
    v: 1, app: "myfinder-device-battery", nick: "普通支持者", tier: "supporter", key_id: "supporter-2026", jti: "sup-low",
  });
  const coffeeTok = await signSupporterToken(sub2026.privateKey, {
    v: 1, app: "myfinder-device-battery", nick: "咖啡大佬", tier: "coffee", key_id: "supporter-2026", jti: "sup-coffee", max_dev: 3,
  });
  const founderLegacyTok = await signSupporterToken(primary.privateKey, {
    v: 1, app: "myfinder-device-battery", nick: "曜金元老", tier: "founder",
  });

  // 1) supporter 档允许进群并可完整走通 reserve -> commit（tierLabel 为「项目支持者」）
  const botHeaders = { Authorization: `Bearer ${BOT_SECRET}` };
  const supResp = await handler(postJson("https://fb.ugnas.cc/supporter/v1/qq-join-code", {
    schema: 1, token: supTok, deviceId: "", qqNumber: "100001",
  }), ADDRESS);
  assert.equal(supResp.status, 200);
  const supOk = await supResp.json();
  assert.equal(supOk.groupId, GROUP_ID);
  assert.equal(supOk.tier, "supporter");
  assert.equal(supOk.tierLabel, "项目支持者");
  assert.match(supOk.joinCode, QQ_JOIN_CODE_RE);
  const supReserve = await handler(postJson("https://fb.ugnas.cc/supporter/v1/qq-bot/reserve", {
    schema: 1, groupId: GROUP_ID, code: supOk.joinCode, qqNumber: "100001", flag: "flag-sup",
  }, botHeaders), ADDRESS);
  assert.equal(supReserve.status, 200);
  const supReserveBody = await supReserve.json();
  assert.equal(supReserveBody.tier, "supporter");
  assert.equal(supReserveBody.tierLabel, "项目支持者");
  const supCommit = await handler(postJson("https://fb.ugnas.cc/supporter/v1/qq-bot/commit", {
    schema: 1, groupId: GROUP_ID, code: supOk.joinCode, qqNumber: "100001", flag: "flag-sup",
  }, botHeaders), ADDRESS);
  assert.equal(supCommit.status, 200);
  assert.equal((await supCommit.json()).joinCount, 1);

  // 2) 吊销码禁止换码
  const revResp = await handler(postJson("https://fb.ugnas.cc/supporter/v1/qq-join-code", {
    schema: 1, token: revokedTok, deviceId: "", qqNumber: "100002",
  }), ADDRESS);
  assert.equal(revResp.status, 403);
  assert.equal((await revResp.json()).error, "revoked");

  // 3) 方案 A 限次码未绑定设备禁止换码
  const unboundResp = await handler(postJson("https://fb.ugnas.cc/supporter/v1/qq-join-code", {
    schema: 1, token: coffeeTok, deviceId: DEV_1, qqNumber: "100003",
  }), ADDRESS);
  assert.equal(unboundResp.status, 403);
  assert.equal((await unboundResp.json()).error, "device_not_bound");

  // 绑定 DEV_1 后正常换码
  r2.seedJson(`meta/supporter-bindings/v1/${sha256Hex(coffeeTok)}.json`, {
    schema: 1,
    tokenHash: sha256Hex(coffeeTok),
    maxDevices: 3,
    devices: [{ deviceId: DEV_1, firstBoundAt: new Date(clock).toISOString() }],
  });
  const ok1Resp = await handler(postJson("https://fb.ugnas.cc/supporter/v1/qq-join-code", {
    schema: 1, token: coffeeTok, deviceId: DEV_1, qqNumber: "100003",
  }), ADDRESS);
  assert.equal(ok1Resp.status, 200);
  const ok1 = await ok1Resp.json();
  assert.equal(ok1.groupId, GROUP_ID);
  assert.equal(ok1.tierLabel, "咖啡支持者");
  assert.equal(ok1.alreadyBound, false);
  assert.match(ok1.joinCode, QQ_JOIN_CODE_RE);

  // DEV_2 未绑定仍拒
  const unbound2Resp = await handler(postJson("https://fb.ugnas.cc/supporter/v1/qq-join-code", {
    schema: 1, token: coffeeTok, deviceId: DEV_2, qqNumber: "100003",
  }), ADDRESS);
  assert.equal(unbound2Resp.status, 403);
  assert.equal((await unbound2Resp.json()).error, "device_not_bound");

  // 4) 入群前（join_count=0）自助改绑 QQ 放行且旧码作废；改回原 QQ 正常继续
  const otherQqResp = await handler(postJson("https://fb.ugnas.cc/supporter/v1/qq-join-code", {
    schema: 1, token: coffeeTok, deviceId: DEV_1, qqNumber: "999999",
  }), ADDRESS);
  assert.equal(otherQqResp.status, 200);
  const otherQqBody = await otherQqResp.json();
  assert.equal(otherQqBody.reboundBeforeJoin, true);
  assert.equal(otherQqBody.qqNumber, "999999");

  // 5) 改回 100003 重发 -> 旧码（含 ok1）立即作废
  const ok2Resp = await handler(postJson("https://fb.ugnas.cc/supporter/v1/qq-join-code", {
    schema: 1, token: coffeeTok, deviceId: DEV_1, qqNumber: "100003",
  }), ADDRESS);
  assert.equal(ok2Resp.status, 200);
  const ok2 = await ok2Resp.json();
  assert.equal(ok2.reboundBeforeJoin, true);
  assert.notEqual(ok2.joinCode, ok1.joinCode);

  // 旧码 reserve 被拒
  const oldReserve = await handler(postJson("https://fb.ugnas.cc/supporter/v1/qq-bot/reserve", {
    schema: 1, groupId: GROUP_ID, code: ok1.joinCode, qqNumber: "100003", flag: "flag-old",
  }, botHeaders), ADDRESS);
  assert.equal(oldReserve.status, 409);
  assert.equal((await oldReserve.json()).error, "code_superseded");

  // 6) bot 接口鉴权门禁
  const noAuthResp = await handler(postJson("https://fb.ugnas.cc/supporter/v1/qq-bot/reserve", {
    schema: 1, groupId: GROUP_ID, code: ok2.joinCode, qqNumber: "100003", flag: "flag-1",
  }), ADDRESS);
  assert.equal(noAuthResp.status, 403);

  // 7) 错 QQ reserve 被拒且不消耗原码
  const wrongQqReserve = await handler(postJson("https://fb.ugnas.cc/supporter/v1/qq-bot/reserve", {
    schema: 1, groupId: GROUP_ID, code: ok2.joinCode, qqNumber: "888888", flag: "flag-wrong",
  }, botHeaders), ADDRESS);
  assert.equal(wrongQqReserve.status, 403);
  assert.equal((await wrongQqReserve.json()).error, "qq_mismatch");

  // 8) 正常 reserve -> 同 flag 幂等 -> release -> 再次 reserve -> commit
  const r1 = await handler(postJson("https://fb.ugnas.cc/supporter/v1/qq-bot/reserve", {
    schema: 1, groupId: GROUP_ID, code: ok2.joinCode, qqNumber: "100003", flag: "flag-a",
  }, botHeaders), ADDRESS);
  assert.equal(r1.status, 200);
  assert.equal((await r1.json()).idempotent, false);

  const r1Dup = await handler(postJson("https://fb.ugnas.cc/supporter/v1/qq-bot/reserve", {
    schema: 1, groupId: GROUP_ID, code: ok2.joinCode, qqNumber: "100003", flag: "flag-a",
  }, botHeaders), ADDRESS);
  assert.equal(r1Dup.status, 200);
  assert.equal((await r1Dup.json()).idempotent, true);

  const rOtherFlag = await handler(postJson("https://fb.ugnas.cc/supporter/v1/qq-bot/reserve", {
    schema: 1, groupId: GROUP_ID, code: ok2.joinCode, qqNumber: "100003", flag: "flag-b",
  }, botHeaders), ADDRESS);
  assert.equal(rOtherFlag.status, 409);
  assert.equal((await rOtherFlag.json()).error, "code_in_use");

  const rel = await handler(postJson("https://fb.ugnas.cc/supporter/v1/qq-bot/release", {
    schema: 1, groupId: GROUP_ID, code: ok2.joinCode, qqNumber: "100003", flag: "flag-a", reason: "approve_failed",
  }, botHeaders), ADDRESS);
  assert.equal(rel.status, 200);
  assert.equal((await rel.json()).currentStatus, "active");

  const r2Res = await handler(postJson("https://fb.ugnas.cc/supporter/v1/qq-bot/reserve", {
    schema: 1, groupId: GROUP_ID, code: ok2.joinCode, qqNumber: "100003", flag: "flag-c",
  }, botHeaders), ADDRESS);
  assert.equal(r2Res.status, 200);

  const c1 = await handler(postJson("https://fb.ugnas.cc/supporter/v1/qq-bot/commit", {
    schema: 1, groupId: GROUP_ID, code: ok2.joinCode, qqNumber: "100003", flag: "flag-c",
  }, botHeaders), ADDRESS);
  assert.equal(c1.status, 200);
  assert.equal((await c1.json()).joinCount, 1);

  // 入群后（join_count=1），同一权益禁止绑到另一个 QQ，并仅返回脱敏 QQ
  const postJoinOtherQq = await handler(postJson("https://fb.ugnas.cc/supporter/v1/qq-join-code", {
    schema: 1, token: coffeeTok, deviceId: DEV_1, qqNumber: "999999",
  }), ADDRESS);
  assert.equal(postJoinOtherQq.status, 403);
  const postJoinOtherBody = await postJoinOtherQq.json();
  assert.equal(postJoinOtherBody.error, "qq_already_bound");
  assert.equal(postJoinOtherBody.maskedQq, "10***3");

  // 9) 退群后同 QQ 允许重取短码重复进群
  const rejoinIssue = await handler(postJson("https://fb.ugnas.cc/supporter/v1/qq-join-code", {
    schema: 1, token: coffeeTok, deviceId: DEV_1, qqNumber: "100003",
  }), ADDRESS);
  assert.equal(rejoinIssue.status, 200);
  const rejoin = await rejoinIssue.json();
  const r3 = await handler(postJson("https://fb.ugnas.cc/supporter/v1/qq-bot/reserve", {
    schema: 1, groupId: GROUP_ID, code: rejoin.joinCode, qqNumber: "100003", flag: "flag-d",
  }, botHeaders), ADDRESS);
  assert.equal(r3.status, 200);
  const c2 = await handler(postJson("https://fb.ugnas.cc/supporter/v1/qq-bot/commit", {
    schema: 1, groupId: GROUP_ID, code: rejoin.joinCode, qqNumber: "100003", flag: "flag-d",
  }, botHeaders), ADDRESS);
  assert.equal(c2.status, 200);
  assert.equal((await c2.json()).joinCount, 2);

  // 10) 老式主钥 founder 码（无 max_dev）免设备绑定 + 过期拦截
  const legacyResp = await handler(postJson("https://fb.ugnas.cc/supporter/v1/qq-join-code", {
    schema: 1, token: founderLegacyTok, deviceId: "", qqNumber: "591459380",
  }), ADDRESS);
  assert.equal(legacyResp.status, 200);
  const legacy = await legacyResp.json();
  assert.equal(legacy.tierLabel, "核心赞助者");
  clock += 1801 * 1000;
  const expReserve = await handler(postJson("https://fb.ugnas.cc/supporter/v1/qq-bot/reserve", {
    schema: 1, groupId: GROUP_ID, code: legacy.joinCode, qqNumber: "591459380", flag: "flag-exp",
  }, botHeaders), ADDRESS);
  assert.equal(expReserve.status, 410);
  assert.equal((await expReserve.json()).error, "code_expired");

  // 11) 审计表不得包含完整短码或长感谢码
  for (const row of store._debug.audit) {
    assert.equal(row.code_prefix.includes(ok2.joinCode), false);
    assert.equal(row.code_prefix.includes("MF-SUP1."), false);
  }
});

test("qq-bot endpoints fail closed (404) when verify secret is missing", async () => {
  const store = createInMemoryQqVipStore({ now: () => BASE_NOW });
  const handler = createHandler({
    qqVipStore: store,
    qqBotVerifySecret: "",
    qqVipGroupId: GROUP_ID,
  });
  const resp = await handler(postJson("https://fb.ugnas.cc/supporter/v1/qq-bot/reserve", {
    schema: 1, groupId: GROUP_ID, code: "MFQQ-2222222222", qqNumber: "123456", flag: "f1",
  }, { Authorization: `Bearer ${BOT_SECRET}` }), ADDRESS);
  assert.equal(resp.status, 404);
});

test("qq-vip detects JSON-serialized revoked arrays and supports admin lookup/rebind/revoke", async () => {
  let clock = BASE_NOW;
  const sub2026 = await generateRsaPair();
  const store = createInMemoryQqVipStore({ now: () => clock });
  const botHeaders = { Authorization: `Bearer ${BOT_SECRET}` };

  const handler = createHandler({
    now: () => clock,
    supporterSubPublicJwks: { "supporter-2026": sub2026.publicJwk },
    qqVipStore: store,
    qqBotVerifySecret: BOT_SECRET,
    qqVipGroupId: GROUP_ID,
  });

  const tok = await signSupporterToken(sub2026.privateKey, {
    v: 1, app: "myfinder-device-battery", nick: "测试大侠", tier: "founder", key_id: "supporter-2026", jti: "sup-adm1",
  });
  const tokHash = sha256Hex(tok);

  // 1) 签发短码
  const issue1 = await (await handler(postJson("https://fb.ugnas.cc/supporter/v1/qq-join-code", {
    schema: 1, token: tok, deviceId: "", qqNumber: "222333444",
  }), ADDRESS)).json();
  assert.match(issue1.joinCode, QQ_JOIN_CODE_RE);

  // 2) 直接模拟 DO 反序列化后传入普通 Array 形态的 revokedHashes（必须命中拦截）
  const revArrRes = await store.reserveJoinCode({
    code: issue1.joinCode,
    qqNumber: "222333444",
    flag: "flag-rev-arr",
    revokedHashes: { fullSet: [tokHash], prefixSet: [] },
  });
  assert.equal(revArrRes.ok, false);
  assert.equal(revArrRes.status, 403);
  assert.equal(revArrRes.code, "revoked");

  // 3) 另起一笔验证 admin/lookup、admin/rebind、admin/revoke
  const issue2 = await (await handler(postJson("https://fb.ugnas.cc/supporter/v1/qq-join-code", {
    schema: 1, token: tok, deviceId: "", qqNumber: "222333444",
  }), ADDRESS)).json();

  const lookupRes = await (await handler(postJson("https://fb.ugnas.cc/supporter/v1/qq-bot/admin/lookup", {
    schema: 1, groupId: GROUP_ID, query: "测试大侠",
  }, botHeaders), ADDRESS)).json();
  assert.equal(lookupRes.ok, true);
  assert.equal(lookupRes.items.length, 1);
  assert.equal(lookupRes.items[0].qqNumber, "222333444");

  const rebindRes = await (await handler(postJson("https://fb.ugnas.cc/supporter/v1/qq-bot/admin/rebind", {
    schema: 1, groupId: GROUP_ID, entitlementId: "", oldQqNumber: "222333444", newQqNumber: "555666777",
  }, botHeaders), ADDRESS)).json();
  assert.equal(rebindRes.ok, true);
  assert.equal(rebindRes.newQqNumber, "555666777");

  // 旧码在换绑后必须失效（superseded -> 409）
  const oldCodeRes = await handler(postJson("https://fb.ugnas.cc/supporter/v1/qq-bot/reserve", {
    schema: 1, groupId: GROUP_ID, code: issue2.joinCode, qqNumber: "222333444", flag: "flag-old-after-rebind",
  }, botHeaders), ADDRESS);
  assert.equal(oldCodeRes.status, 409);
  assert.equal((await oldCodeRes.json()).error, "code_superseded");

  // 新 QQ 可重取码
  const issueNewQq = await handler(postJson("https://fb.ugnas.cc/supporter/v1/qq-join-code", {
    schema: 1, token: tok, deviceId: "", qqNumber: "555666777",
  }), ADDRESS);
  assert.equal(issueNewQq.status, 200);
  const newCodeObj = await issueNewQq.json();

  // admin/revoke 后，issue 与 reserve 均返回 403 revoked
  const revokeRes = await (await handler(postJson("https://fb.ugnas.cc/supporter/v1/qq-bot/admin/revoke", {
    schema: 1, groupId: GROUP_ID, entitlementId: "jti:sup-adm1", qqNumber: "", reason: "leaked",
  }, botHeaders), ADDRESS)).json();
  assert.equal(revokeRes.ok, true);
  assert.ok(revokeRes.revokedAt);

  const reserveAfterRevoke = await handler(postJson("https://fb.ugnas.cc/supporter/v1/qq-bot/reserve", {
    schema: 1, groupId: GROUP_ID, code: newCodeObj.joinCode, qqNumber: "555666777", flag: "flag-after-revoke",
  }, botHeaders), ADDRESS);
  assert.equal(reserveAfterRevoke.status, 403);
  assert.equal((await reserveAfterRevoke.json()).error, "revoked");

  const issueAfterRevoke = await handler(postJson("https://fb.ugnas.cc/supporter/v1/qq-join-code", {
    schema: 1, token: tok, deviceId: "", qqNumber: "555666777",
  }), ADDRESS);
  assert.equal(issueAfterRevoke.status, 403);
  assert.equal((await issueAfterRevoke.json()).error, "revoked");
});

test("qq-vip P0-1 claim vault and P1-7/P1-8/P1-9/P1-10 hardening", async () => {
  let clock = BASE_NOW;
  const sub2026 = await generateRsaPair();
  const r2 = fakeR2();
  const store = createInMemoryQqVipStore({ now: () => clock });
  const botHeaders = { Authorization: `Bearer ${BOT_SECRET}` };

  const handler = createHandler({
    updateStore: r2,
    now: () => clock,
    supporterSubPublicJwks: { "supporter-2026": sub2026.publicJwk },
    qqVipStore: store,
    qqBotVerifySecret: BOT_SECRET,
    qqVipGroupId: GROUP_ID,
  });

  const supTok = await signSupporterToken(sub2026.privateKey, {
    v: 1, app: "myfinder-device-battery", nick: "小支持者", tier: "supporter", key_id: "supporter-2026", jti: "sup-p1-s1",
  });
  const founderTok = await signSupporterToken(sub2026.privateKey, {
    v: 1, app: "myfinder-device-battery", nick: "升档大佬", tier: "founder", key_id: "supporter-2026", jti: "sup-p1-f1",
  });

  // P0-1: Claim Vault put/fetch 与错 replyKey 拦截
  const replyKeyBytes = new Uint8Array(32).fill(7);
  const replyKey = toBase64Url(replyKeyBytes);
  const wrongKey = toBase64Url(new Uint8Array(32).fill(8));
  const rHashBuf = await webcrypto.subtle.digest("SHA-256", new TextEncoder().encode("myfinder/reply/v1\0" + replyKey));
  const rHash = Buffer.from(rHashBuf).toString("hex");

  const putUnauth = await handler(postJson("https://fb.ugnas.cc/supporter/v1/claim-vault/put", {
    schema: 1, number: 123, replyHash: rHash, token: supTok, tier: "supporter", nick: "小支持者",
  }), ADDRESS);
  assert.equal(putUnauth.status, 403);

  const putOk = await handler(postJson("https://fb.ugnas.cc/supporter/v1/claim-vault/put", {
    schema: 1, number: 123, replyHash: rHash, token: supTok, tier: "supporter", nick: "小支持者",
  }, botHeaders), ADDRESS);
  assert.equal(putOk.status, 200);

  const fetchWrong = await handler(postJson("https://fb.ugnas.cc/supporter/v1/claim-vault/fetch", {
    schema: 1, number: 123, replyKey: wrongKey,
  }), ADDRESS);
  assert.equal(fetchWrong.status, 403);

  const fetchOk = await handler(postJson("https://fb.ugnas.cc/supporter/v1/claim-vault/fetch", {
    schema: 1, number: 123, replyKey,
  }), ADDRESS);
  assert.equal(fetchOk.status, 200);
  const fetchBody = await fetchOk.json();
  assert.equal(fetchBody.token, supTok);
  assert.equal(fetchBody.tier, "supporter");

  // P1-7: join_count=0 且无预留时允许自助改绑 QQ
  const i1 = await (await handler(postJson("https://fb.ugnas.cc/supporter/v1/qq-join-code", {
    schema: 1, token: supTok, deviceId: "", qqNumber: "111222333",
  }), ADDRESS)).json();
  const i2 = await (await handler(postJson("https://fb.ugnas.cc/supporter/v1/qq-join-code", {
    schema: 1, token: supTok, deviceId: "", qqNumber: "444555666",
  }), ADDRESS)).json();
  assert.equal(i2.reboundBeforeJoin, true);
  assert.equal(i2.qqNumber, "444555666");

  // 旧码失效
  const oldRes = await handler(postJson("https://fb.ugnas.cc/supporter/v1/qq-bot/reserve", {
    schema: 1, groupId: GROUP_ID, code: i1.joinCode, qqNumber: "111222333", flag: "f-old",
  }, botHeaders), ADDRESS);
  assert.equal(oldRes.status, 409);
  assert.equal((await oldRes.json()).error, "code_superseded");

  // P1-10: release 在已有更新口令时绝不复活旧码
  const r2Res = await handler(postJson("https://fb.ugnas.cc/supporter/v1/qq-bot/reserve", {
    schema: 1, groupId: GROUP_ID, code: i2.joinCode, qqNumber: "444555666", flag: "f-i2",
  }, botHeaders), ADDRESS);
  assert.equal(r2Res.status, 200);
  // 预留期间禁止自助改绑
  const blockedRebind = await handler(postJson("https://fb.ugnas.cc/supporter/v1/qq-join-code", {
    schema: 1, token: supTok, deviceId: "", qqNumber: "777888999",
  }), ADDRESS);
  assert.equal(blockedRebind.status, 403);
  assert.equal((await blockedRebind.json()).error, "qq_already_bound");

  // 先让 i2 的预留超期后签发 i3，再 release i2 应变为 superseded 而非 active
  clock += 6 * 60 * 1000;
  const i3 = await (await handler(postJson("https://fb.ugnas.cc/supporter/v1/qq-join-code", {
    schema: 1, token: supTok, deviceId: "", qqNumber: "444555666",
  }), ADDRESS)).json();
  const relI2 = await (await handler(postJson("https://fb.ugnas.cc/supporter/v1/qq-bot/release", {
    schema: 1, groupId: GROUP_ID, code: i2.joinCode, qqNumber: "444555666", flag: "f-i2", reason: "late_fail",
  }, botHeaders), ADDRESS)).json();
  assert.ok(relI2.currentStatus === "superseded" || relI2.currentStatus === "expired");
  assert.notEqual(relI2.currentStatus, "active");

  // i3 核销入群后（join_count=1），禁止自助改绑 QQ
  assert.equal((await handler(postJson("https://fb.ugnas.cc/supporter/v1/qq-bot/reserve", {
    schema: 1, groupId: GROUP_ID, code: i3.joinCode, qqNumber: "444555666", flag: "f-i3",
  }, botHeaders), ADDRESS)).status, 200);
  assert.equal((await handler(postJson("https://fb.ugnas.cc/supporter/v1/qq-bot/commit", {
    schema: 1, groupId: GROUP_ID, code: i3.joinCode, qqNumber: "444555666", flag: "f-i3",
  }, botHeaders), ADDRESS)).status, 200);
  const afterJoin = await handler(postJson("https://fb.ugnas.cc/supporter/v1/qq-join-code", {
    schema: 1, token: supTok, deviceId: "", qqNumber: "777888999",
  }), ADDRESS);
  assert.equal(afterJoin.status, 403);
  assert.equal((await afterJoin.json()).error, "qq_already_bound");

  // P1-8: 同 QQ 绑第二枚 founder 权益后 member-status 返回最高有效档位 founder
  const f1 = await (await handler(postJson("https://fb.ugnas.cc/supporter/v1/qq-join-code", {
    schema: 1, token: founderTok, deviceId: "", qqNumber: "444555666",
  }), ADDRESS)).json();
  assert.ok(f1.joinCode);
  const msHigh = await (await handler(postJson("https://fb.ugnas.cc/supporter/v1/qq-bot/member-status", {
    schema: 1, groupId: GROUP_ID, qqNumber: "444555666",
  }, botHeaders), ADDRESS)).json();
  assert.equal(msHigh.found, true);
  assert.equal(msHigh.active, true);
  assert.equal(msHigh.tier, "founder");
  assert.equal(msHigh.activeCount, 2);

  // 同 QQ 存在 2 枚权益时 admin/rebind 返回 409 + candidates
  const ambig = await handler(postJson("https://fb.ugnas.cc/supporter/v1/qq-bot/admin/rebind", {
    schema: 1, groupId: GROUP_ID, entitlementId: "", oldQqNumber: "444555666", newQqNumber: "999888777",
  }, botHeaders), ADDRESS);
  assert.equal(ambig.status, 409);
  const ambigBody = await ambig.json();
  assert.equal(ambigBody.error, "ambiguous_target");
  assert.equal(ambigBody.candidates.length, 2);

  // P1-9: 同时传 entitlementId 与不匹配的 oldQqNumber 返回 409 qq_mismatch
  const mismatch = await handler(postJson("https://fb.ugnas.cc/supporter/v1/qq-bot/admin/rebind", {
    schema: 1, groupId: GROUP_ID, entitlementId: "jti:sup-p1-f1", oldQqNumber: "123456", newQqNumber: "999888777",
  }, botHeaders), ADDRESS);
  assert.equal(mismatch.status, 409);
  assert.equal((await mismatch.json()).error, "qq_mismatch");

  // 吊销两枚权益后 member-status 返回 allRevoked: true
  assert.equal((await handler(postJson("https://fb.ugnas.cc/supporter/v1/qq-bot/admin/revoke", {
    schema: 1, groupId: GROUP_ID, entitlementId: "jti:sup-p1-f1", qqNumber: "444555666", reason: "test",
  }, botHeaders), ADDRESS)).status, 200);
  // 重复吊销幂等返回 200
  const dupRev = await (await handler(postJson("https://fb.ugnas.cc/supporter/v1/qq-bot/admin/revoke", {
    schema: 1, groupId: GROUP_ID, entitlementId: "jti:sup-p1-f1", qqNumber: "444555666", reason: "test",
  }, botHeaders), ADDRESS)).json();
  assert.equal(dupRev.idempotent, true);
  assert.equal((await handler(postJson("https://fb.ugnas.cc/supporter/v1/qq-bot/admin/revoke", {
    schema: 1, groupId: GROUP_ID, entitlementId: "jti:sup-p1-s1", qqNumber: "444555666", reason: "test",
  }, botHeaders), ADDRESS)).status, 200);
  const msRev = await (await handler(postJson("https://fb.ugnas.cc/supporter/v1/qq-bot/member-status", {
    schema: 1, groupId: GROUP_ID, qqNumber: "444555666",
  }, botHeaders), ADDRESS)).json();
  assert.equal(msRev.found, true);
  assert.equal(msRev.active, false);
  assert.equal(msRev.allRevoked, true);
});

test("publicComments redacts leaked MF-SUP1 tokens in /feedback/replies", async () => {
  const tokSample = "MF-SUP1." + toBase64Url(new TextEncoder().encode('{"v":1}')) + "." + toBase64Url(new Uint8Array(32).fill(1));
  const handler = createHandler({
    fetch: async (url) => {
      if (String(url).endsWith("/issues/42")) {
        return new Response(JSON.stringify({
          number: 42, state: "open", locked: false, comments: 1,
          labels: [{ name: "in-app-feedback" }],
          user: { id: 41898282 },
          body: "测试反馈",
        }), { status: 200, headers: { "Content-Type": "application/json" } });
      }
      if (String(url).includes("/issues/42/comments")) {
        return new Response(JSON.stringify([{
          id: 9001,
          user: { id: 50058348 },
          created_at: "2026-12-22T00:00:00Z",
          updated_at: "2026-12-22T00:00:00Z",
          body: `已核对：\n\`\`\`\n${tokSample}\n\`\`\``,
        }]), { status: 200, headers: { "Content-Type": "application/json" } });
      }
      return new Response("{}", { status: 404 });
    },
  });
  const resp = await handler(postJson("https://fb.ugnas.cc/feedback/replies", { schema: 1, numbers: [42] }), ADDRESS);
  assert.equal(resp.status, 200);
  const data = await resp.json();
  const txt = data.items[0].comments[0].text;
  assert.equal(txt.includes("MF-SUP1."), false);
  assert.equal(txt.includes("一键领取"), true);
});

test("offline2fa derives exact golden vector across activate, qq-join-code, and claim-vault/fetch", async () => {
  const TEST_MK = "00112233445566778899aabbccddeeff00112233445566778899aabbccddeeff";
  const rsaPair = await generateRsaPair();
  const leasePair = await webcrypto.subtle.generateKey(
    { name: "RSASSA-PKCS1-v1_5", modulusLength: 2048, publicExponent: new Uint8Array([1, 0, 1]), hash: "SHA-256" },
    true,
    ["sign", "verify"],
  );
  const leasePrivateJwk = await webcrypto.subtle.exportKey("jwk", leasePair.privateKey);
  const tok = await signSupporterToken(rsaPair.privateKey, {
    v: 1, app: "myfinder-device-battery", nick: "离线兜底友", tier: "coffee", jti: "sup-2fa-golden", max_dev: 3,
  });
  const tokHash = sha256Hex(tok);
  const expectedTag = "C" + tokHash.slice(0, 10).toUpperCase();
  const { createHmac } = await import("node:crypto");
  const ALPHA = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";
  const b32 = (bytes) => {
    let bits = 0, val = 0, out = "";
    for (const b of bytes) { val = (val << 8) | b; bits += 8; while (bits >= 5) { out += ALPHA[(val >>> (bits - 5)) & 31]; bits -= 5; } }
    if (bits > 0) out += ALPHA[(val << (5 - bits)) & 31];
    return out;
  };
  const expectedSecret = b32(createHmac("sha256", Buffer.from(TEST_MK, "utf8")).update("mf-qq-2fa:v1|" + expectedTag, "utf8").digest().subarray(0, 20));
  // Validate fixed cross-language golden vector directly as well
  const goldenSec = b32(createHmac("sha256", Buffer.from(TEST_MK, "utf8")).update("mf-qq-2fa:v1|CA1B2C3D4E5", "utf8").digest().subarray(0, 20));
  assert.equal(goldenSec, "LYW3IDHMETAMB6GNP4LFIDD3BUJYVCN5");

  const r2 = fakeR2();
  const replyKey = toBase64Url(new Uint8Array(32).fill(7));
  const rHashBuf = await webcrypto.subtle.digest("SHA-256", new TextEncoder().encode("myfinder/reply/v1\0" + replyKey));
  const rHash = Buffer.from(rHashBuf).toString("hex");
  r2.seedJson("meta/supporter-claim-vault/v1/777.json", {
    schema: 1, number: 777, token: tok, tier: "coffee", nick: "离线兜底友",
    replyHash: rHash,
  });
  const store = createInMemoryQqVipStore({ now: () => BASE_NOW });
  const handlerOn = createHandler({
    updateStore: r2, now: () => BASE_NOW, supporterPublicJwk: rsaPair.publicJwk,
    supporterLeasePrivateJwk: leasePrivateJwk, qqVipStore: store, qqBotVerifySecret: BOT_SECRET,
    vip2faMasterKey: TEST_MK, qqVipGroupId: GROUP_ID, qqVipGroupName: "My Devices Battery VIP",
  });
  // 1) activate
  const actBody = await (await handlerOn(postJson("https://fb.ugnas.cc/supporter/v1/activate", { schema: 1, token: tok, deviceId: DEV_1 }), ADDRESS)).json();
  assert.deepEqual(actBody.offline2fa, { tag: expectedTag, secret: expectedSecret, groupId: GROUP_ID, groupName: "My Devices Battery VIP" });
  // 2) qq-join-code
  const joinBody = await (await handlerOn(postJson("https://fb.ugnas.cc/supporter/v1/qq-join-code", { schema: 1, token: tok, deviceId: DEV_1, qqNumber: "591459380" }), ADDRESS)).json();
  assert.deepEqual(joinBody.offline2fa, actBody.offline2fa);
  // 3) claim-vault/fetch
  const vaultBody = await (await handlerOn(postJson("https://fb.ugnas.cc/supporter/v1/claim-vault/fetch", { schema: 1, number: 777, replyKey }), ADDRESS)).json();
  assert.deepEqual(vaultBody.offline2fa, actBody.offline2fa);

  // 4) omitted when master key is empty; never returned on 401 failure
  const handlerOff = createHandler({
    updateStore: r2, now: () => BASE_NOW, supporterPublicJwk: rsaPair.publicJwk,
    supporterLeasePrivateJwk: leasePrivateJwk, qqVipStore: store, qqBotVerifySecret: BOT_SECRET,
  });
  const actOff = await (await handlerOff(postJson("https://fb.ugnas.cc/supporter/v1/activate", { schema: 1, token: tok, deviceId: DEV_1 }), ADDRESS)).json();
  assert.equal("offline2fa" in actOff, false);
  const badAct = await handlerOn(postJson("https://fb.ugnas.cc/supporter/v1/activate", { schema: 1, token: "MF-SUP1.bad.bad", deviceId: DEV_1 }), ADDRESS);
  assert.equal(badAct.status, 401);
  assert.equal("offline2fa" in (await badAct.json()), false);
});

test("offline-2fa-sync prevents dual-QQ binding, merges into online issue, triggers webhook on admin revoke/rebind, and keeps expired reservation committable within 24h", async () => {
  let clock = BASE_NOW;
  const rsa = await generateRsaPair();
  const r2 = fakeR2();
  const store = createInMemoryQqVipStore({ now: () => clock });
  const webhookCalls = [];
  const scheduled = [];
  const ctx = { waitUntil(p) { scheduled.push(p); } };
  const botHeaders = { Authorization: `Bearer ${BOT_SECRET}` };
  const hookSecret = "b".repeat(64);

  const tok = await signSupporterToken(rsa.privateKey, {
    v: 1, app: "myfinder-device-battery", nick: "跨通道测试", tier: "coffee", jti: "sup-cross-1",
  });
  const tokHash = sha256Hex(tok);
  const tag = "C" + tokHash.slice(0, 10).toUpperCase();

  const handler = createHandler({
    updateStore: r2,
    now: () => clock,
    supporterPublicJwk: rsa.publicJwk,
    qqVipStore: store,
    qqBotVerifySecret: BOT_SECRET,
    qqBotWebhookUrl: "https://bot.internal:5140/",
    qqBotWebhookSecret: hookSecret,
    qqVipGroupId: GROUP_ID,
    qqVipGroupName: "my finder VIP",
    qqVipCodeTtlSeconds: 1800,
    fetch: async (url, init) => {
      webhookCalls.push({ url, headers: init.headers, body: JSON.parse(init.body) });
      return new Response(JSON.stringify({ ok: true }), { status: 200 });
    },
  });

  // 1) Offline 2FA sync creates placeholder binding for 100010 (idempotent on replay)
  const sync1 = await handler(postJson("https://fb.ugnas.cc/supporter/v1/qq-bot/offline-2fa-sync", {
    schema: 1, groupId: GROUP_ID, tag, qqNumber: "100010", tier: "coffee", slot: 100, eventKey: "evt-1",
  }, botHeaders), ADDRESS, ctx);
  assert.equal(sync1.status, 200);
  const sync1Body = await sync1.json();
  assert.equal(sync1Body.entitlementId, `tag:${tag}`);
  assert.equal(sync1Body.joinCount, 1);

  const syncDup = await handler(postJson("https://fb.ugnas.cc/supporter/v1/qq-bot/offline-2fa-sync", {
    schema: 1, groupId: GROUP_ID, tag, qqNumber: "100010", tier: "coffee", slot: 100, eventKey: "evt-1",
  }, botHeaders), ADDRESS, ctx);
  assert.equal(syncDup.status, 200);
  assert.equal((await syncDup.json()).idempotent, true);

  // Different QQ via offline sync is rejected (409)
  const syncConflict = await handler(postJson("https://fb.ugnas.cc/supporter/v1/qq-bot/offline-2fa-sync", {
    schema: 1, groupId: GROUP_ID, tag, qqNumber: "100020", tier: "coffee", slot: 101, eventKey: "evt-2",
  }, botHeaders), ADDRESS, ctx);
  assert.equal(syncConflict.status, 409);
  assert.equal((await syncConflict.json()).error, "qq_already_bound");

  // Online issue with DIFFERENT QQ is rejected because offline placeholder already bound 100010
  const issueOther = await handler(postJson("https://fb.ugnas.cc/supporter/v1/qq-join-code", {
    schema: 1, token: tok, deviceId: "", qqNumber: "100020",
  }), ADDRESS, ctx);
  assert.equal(issueOther.status, 403);
  assert.equal((await issueOther.json()).error, "qq_already_bound");

  // Online issue with SAME QQ merges placeholder (join_count preserved) and issues code
  const issueSame = await handler(postJson("https://fb.ugnas.cc/supporter/v1/qq-join-code", {
    schema: 1, token: tok, deviceId: "", qqNumber: "100010",
  }), ADDRESS, ctx);
  assert.equal(issueSame.status, 200);
  const code1 = (await issueSame.json()).joinCode;
  assert.equal(store._debug.bindings.has(`tag:${tag}`), false);
  assert.equal(store._debug.bindings.get("jti:sup-cross-1").join_count, 1);
  assert.equal(store._debug.bindings.get("jti:sup-cross-1").offline_tag, tag);

  // 2) P1-17: Reserve code1, advance 6 min, re-issue marks code1 expired WITHOUT dropping reservation_id.
  const res1 = await handler(postJson("https://fb.ugnas.cc/supporter/v1/qq-bot/reserve", {
    schema: 1, groupId: GROUP_ID, code: code1, qqNumber: "100010", flag: "flag-p117",
  }, botHeaders), ADDRESS, ctx);
  assert.equal(res1.status, 200);

  clock += 6 * 60 * 1000;
  const issue2 = await handler(postJson("https://fb.ugnas.cc/supporter/v1/qq-join-code", {
    schema: 1, token: tok, deviceId: "", qqNumber: "100010",
  }), ADDRESS, ctx);
  assert.equal(issue2.status, 200);
  assert.equal(store._debug.codes.get(code1).status, "expired");
  assert.equal(store._debug.codes.get(code1).reservation_id, "flag-p117");

  // Wrong flag still gets 409 reservation_mismatch
  const badCommit = await handler(postJson("https://fb.ugnas.cc/supporter/v1/qq-bot/commit", {
    schema: 1, groupId: GROUP_ID, code: code1, qqNumber: "100010", flag: "flag-other",
  }, botHeaders), ADDRESS, ctx);
  assert.equal(badCommit.status, 409);
  assert.equal((await badCommit.json()).error, "reservation_mismatch");

  // Original flag can still commit within 24h window
  const okCommit = await handler(postJson("https://fb.ugnas.cc/supporter/v1/qq-bot/commit", {
    schema: 1, groupId: GROUP_ID, code: code1, qqNumber: "100010", flag: "flag-p117",
  }, botHeaders), ADDRESS, ctx);
  assert.equal(okCommit.status, 200);
  assert.equal((await okCommit.json()).joinCount, 2);

  // Separate code past 25h gets 410 code_expired
  const code2 = (await handler(postJson("https://fb.ugnas.cc/supporter/v1/qq-join-code", {
    schema: 1, token: tok, deviceId: "", qqNumber: "100010",
  }), ADDRESS, ctx).then((r) => r.json())).joinCode;
  await handler(postJson("https://fb.ugnas.cc/supporter/v1/qq-bot/reserve", {
    schema: 1, groupId: GROUP_ID, code: code2, qqNumber: "100010", flag: "flag-25h",
  }, botHeaders), ADDRESS, ctx);
  clock += 25 * 60 * 60 * 1000;
  const expiredCommit = await handler(postJson("https://fb.ugnas.cc/supporter/v1/qq-bot/commit", {
    schema: 1, groupId: GROUP_ID, code: code2, qqNumber: "100010", flag: "flag-25h",
  }, botHeaders), ADDRESS, ctx);
  assert.equal(expiredCommit.status, 410);
  assert.equal((await expiredCommit.json()).error, "code_expired");

  // 3) Admin rebind & revoke return offlineTag and dispatch background webhook calls
  const rebindRes = await handler(postJson("https://fb.ugnas.cc/supporter/v1/qq-bot/admin/rebind", {
    schema: 1, groupId: GROUP_ID, entitlementId: "jti:sup-cross-1", oldQqNumber: "100010", newQqNumber: "100099",
  }, botHeaders), ADDRESS, ctx);
  assert.equal(rebindRes.status, 200);
  const rebindBody = await rebindRes.json();
  assert.equal(rebindBody.offlineTag, tag);

  const revokeRes = await handler(postJson("https://fb.ugnas.cc/supporter/v1/qq-bot/admin/revoke", {
    schema: 1, groupId: GROUP_ID, entitlementId: "jti:sup-cross-1", qqNumber: "100099", reason: "test_revoke",
  }, botHeaders), ADDRESS, ctx);
  assert.equal(revokeRes.status, 200);
  const revokeBody = await revokeRes.json();
  assert.equal(revokeBody.offlineTag, tag);

  await Promise.all(scheduled);
  assert.equal(webhookCalls.length, 2);
  assert.equal(webhookCalls[0].url, "https://bot.internal:5140/myfinder-vip/v1/offline-2fa/unbind");
  assert.equal(webhookCalls[0].headers.Authorization, `Bearer ${hookSecret}`);
  assert.equal(webhookCalls[0].body.tag, tag);
  assert.equal(webhookCalls[1].url, "https://bot.internal:5140/myfinder-vip/v1/offline-2fa/revoke");
  assert.equal(webhookCalls[1].body.tag, tag);
});

test("admin/revoke writes dynamic R2 revocation blocking all 6 supporter paths while keeping upgraded sibling valid", async () => {
  const clock = BASE_NOW;
  const rsa = await generateRsaPair();
  const leasePair = await webcrypto.subtle.generateKey(
    { name: "RSASSA-PKCS1-v1_5", modulusLength: 2048, publicExponent: new Uint8Array([1, 0, 1]), hash: "SHA-256" },
    true,
    ["sign", "verify"],
  );
  const leasePrivateJwk = await webcrypto.subtle.exportKey("jwk", leasePair.privateKey);
  const r2 = fakeR2();
  const store = createInMemoryQqVipStore({ now: () => clock });
  const botHeaders = { Authorization: `Bearer ${BOT_SECRET}` };

  const oldTok = await signSupporterToken(rsa.privateKey, {
    v: 1, app: "myfinder-device-battery", nick: "升档旧码", tier: "coffee", jti: "sup-dyn-old", max_dev: 3,
  });
  const newTok = await signSupporterToken(rsa.privateKey, {
    v: 1, app: "myfinder-device-battery", nick: "升档新码", tier: "founder", jti: "sup-dyn-new", max_dev: 5,
  });
  const oldHash = sha256Hex(oldTok);
  const newHash = sha256Hex(newTok);
  const oldTag = "C" + oldHash.slice(0, 10).toUpperCase();
  const newTag = "F" + newHash.slice(0, 10).toUpperCase();

  r2.seedJson(`update/v2/packages/2.0.6/SHA256SUMS.txt`, "abc");
  await r2.put("update/v2/packages/2.0.6/SHA256SUMS.txt", "deadbeef  app.zip\n");
  const replyKeyOld = toBase64Url(new Uint8Array(32).fill(3));
  const replyHashOld = Buffer.from(await webcrypto.subtle.digest("SHA-256", new TextEncoder().encode("myfinder/reply/v1\0" + replyKeyOld))).toString("hex");
  const replyKeyNew = toBase64Url(new Uint8Array(32).fill(4));
  const replyHashNew = Buffer.from(await webcrypto.subtle.digest("SHA-256", new TextEncoder().encode("myfinder/reply/v1\0" + replyKeyNew))).toString("hex");
  r2.seedJson("meta/supporter-claim-vault/v1/801.json", {
    schema: 1, number: 801, replyHash: replyHashOld, token: oldTok, tier: "coffee", nick: "升档旧码",
  });
  r2.seedJson("meta/supporter-claim-vault/v1/802.json", {
    schema: 1, number: 802, replyHash: replyHashNew, token: newTok, tier: "founder", nick: "升档新码",
  });

  const handler = createHandler({
    updateStore: r2,
    now: () => clock,
    supporterPublicJwk: rsa.publicJwk,
    supporterLeasePrivateJwk: leasePrivateJwk,
    qqVipStore: store,
    qqBotVerifySecret: BOT_SECRET,
    qqVipGroupId: GROUP_ID,
    qqVipGroupName: "my finder VIP",
  });

  // Activate both tokens and bind same QQ
  assert.equal((await handler(postJson("https://fb.ugnas.cc/supporter/v1/activate", { schema: 1, token: oldTok, deviceId: DEV_1 }), ADDRESS)).status, 200);
  assert.equal((await handler(postJson("https://fb.ugnas.cc/supporter/v1/activate", { schema: 1, token: newTok, deviceId: DEV_1 }), ADDRESS)).status, 200);
  assert.equal((await handler(postJson("https://fb.ugnas.cc/supporter/v1/qq-join-code", { schema: 1, token: oldTok, deviceId: DEV_1, qqNumber: "555666777" }), ADDRESS)).status, 200);
  assert.equal((await handler(postJson("https://fb.ugnas.cc/supporter/v1/qq-join-code", { schema: 1, token: newTok, deviceId: DEV_1, qqNumber: "555666777" }), ADDRESS)).status, 200);

  // admin/lookup returns offlineTag and updatedAt without exposing tokenHash
  const lookupBody = await (await handler(postJson("https://fb.ugnas.cc/supporter/v1/qq-bot/admin/lookup", {
    schema: 1, groupId: GROUP_ID, query: "555666777",
  }, botHeaders), ADDRESS)).json();
  assert.equal(lookupBody.items.length, 2);
  for (const item of lookupBody.items) {
    assert.equal("tokenHash" in item, false);
    assert.equal("token_hash" in item, false);
    assert.ok(typeof item.updatedAt === "string" && item.updatedAt.length > 0);
  }
  const tags = new Set(lookupBody.items.map((x) => x.offlineTag));
  assert.equal(tags.has(oldTag), true);
  assert.equal(tags.has(newTag), true);

  // Revoke only old entitlement
  const revResp = await handler(postJson("https://fb.ugnas.cc/supporter/v1/qq-bot/admin/revoke", {
    schema: 1, groupId: GROUP_ID, entitlementId: "jti:sup-dyn-old", qqNumber: "555666777", reason: "upgrade_superseded",
  }, botHeaders), ADDRESS);
  assert.equal(revResp.status, 200);
  const revBody = await revResp.json();
  assert.equal(revBody.dynamicRevoked, true);
  assert.equal(revBody.offlineTag, oldTag);
  assert.equal("tokenHash" in revBody, false);
  assert.ok(await r2.get(`meta/supporter-revoked/v1/${oldHash}.json`));

  // Old token is immediately rejected (403 revoked) on all 6 supporter verification paths
  const oldChecks = [
    await handler(postJson("https://fb.ugnas.cc/supporter/v1/activate", { schema: 1, token: oldTok, deviceId: DEV_1 }), ADDRESS),
    await handler(postJson("https://fb.ugnas.cc/supporter/v1/deactivate", { schema: 1, token: oldTok, deviceId: DEV_1 }), ADDRESS),
    await handler(new Request("https://fb.ugnas.cc/update/v2/sponsor/2.0.6/SHA256SUMS.txt", {
      method: "GET", headers: { "X-MyFinder-Supporter": oldTok, "X-MyFinder-Device": DEV_1 },
    }), ADDRESS),
    await handler(postJson("https://fb.ugnas.cc/supporter/v1/qq-join-code", { schema: 1, token: oldTok, deviceId: DEV_1, qqNumber: "555666777" }), ADDRESS),
    await handler(postJson("https://fb.ugnas.cc/supporter/v1/claim-vault/put", {
      schema: 1, number: 803, replyHash: replyHashOld, token: oldTok, tier: "coffee", nick: "升档旧码",
    }, botHeaders), ADDRESS),
    await handler(postJson("https://fb.ugnas.cc/supporter/v1/claim-vault/fetch", { schema: 1, number: 801, replyKey: replyKeyOld }), ADDRESS),
  ];
  for (const r of oldChecks) {
    assert.equal(r.status, 403);
    assert.equal((await r.json()).error, "revoked");
  }

  // New upgraded founder token remains 200 OK across paths
  assert.equal((await handler(postJson("https://fb.ugnas.cc/supporter/v1/activate", { schema: 1, token: newTok, deviceId: DEV_1 }), ADDRESS)).status, 200);
  assert.equal((await handler(new Request("https://fb.ugnas.cc/update/v2/sponsor/2.0.6/SHA256SUMS.txt", {
    method: "GET", headers: { "X-MyFinder-Supporter": newTok, "X-MyFinder-Device": DEV_1 },
  }), ADDRESS)).status, 200);
  assert.equal((await handler(postJson("https://fb.ugnas.cc/supporter/v1/qq-join-code", { schema: 1, token: newTok, deviceId: DEV_1, qqNumber: "555666777" }), ADDRESS)).status, 200);
  assert.equal((await handler(postJson("https://fb.ugnas.cc/supporter/v1/claim-vault/put", {
    schema: 1, number: 804, replyHash: replyHashNew, token: newTok, tier: "founder", nick: "升档新码",
  }, botHeaders), ADDRESS)).status, 200);
  assert.equal((await handler(postJson("https://fb.ugnas.cc/supporter/v1/claim-vault/fetch", { schema: 1, number: 802, replyKey: replyKeyNew }), ADDRESS)).status, 200);
});

test("claim-vault put evicts cached /feedback/replies entry for that issue", async () => {
  const rsa = await generateRsaPair();
  const r2 = fakeR2();
  let upstreamState = "open";
  let upstreamCalls = 0;
  const mockFetch = async (url) => {
    upstreamCalls++;
    if (String(url).includes("/comments")) {
      return Response.json(
        upstreamState === "closed"
          ? [{
              id: 9001,
              user: { id: 50058348 },
              body: "感谢支持，请一键领取。",
              created_at: "2026-12-23T16:00:00Z",
              updated_at: "2026-12-23T16:00:00Z",
            }]
          : [],
        { status: 200 },
      );
    }
    return Response.json({
      number: 950,
      state: upstreamState,
      locked: false,
      comments: upstreamState === "closed" ? 1 : 0,
      labels: [{ name: "in-app-feedback" }],
      body: "<!-- myfinder-reply:v1 sha256=" + "a".repeat(64) + " -->",
    }, { status: 200 });
  };
  const handler = createHandler({
    token: "ghp_mock",
    fetch: mockFetch,
    updateStore: r2,
    supporterPublicJwk: rsa.publicJwk,
    qqBotVerifySecret: BOT_SECRET,
    qqVipGroupId: GROUP_ID,
  });

  const tok = await signSupporterToken(rsa.privateKey, {
    v: 1, app: "myfinder-device-battery", nick: "缓存核验", tier: "supporter", jti: "sup-cache-1",
  });
  const replyHash = "a".repeat(64);
  const botHeaders = { Authorization: `Bearer ${BOT_SECRET}` };

  // Seed cache as open
  const r1 = await (await handler(postJson("https://fb.ugnas.cc/feedback/replies", { schema: 1, numbers: [950] }), ADDRESS)).json();
  assert.equal(r1.items[0].state, "open");
  assert.equal(upstreamCalls, 2);

  // Still cached when state flips upstream
  upstreamState = "closed";
  const r2Cached = await (await handler(postJson("https://fb.ugnas.cc/feedback/replies", { schema: 1, numbers: [950] }), ADDRESS)).json();
  assert.equal(r2Cached.items[0].state, "open");
  assert.equal(upstreamCalls, 2);

  // claim-vault/put evicts reply cache for #950
  const putRes = await handler(postJson("https://fb.ugnas.cc/supporter/v1/claim-vault/put", {
    schema: 1, number: 950, replyHash, token: tok, tier: "supporter", nick: "缓存核验",
  }, botHeaders), ADDRESS);
  assert.equal(putRes.status, 200);

  // Next /feedback/replies (even without fresh: true) fetches fresh upstream state
  const r3 = await (await handler(postJson("https://fb.ugnas.cc/feedback/replies", { schema: 1, numbers: [950] }), ADDRESS)).json();
  assert.equal(r3.items[0].state, "closed");
  assert.equal(r3.items[0].comments.length, 1);
  assert.equal(upstreamCalls, 4);
});
