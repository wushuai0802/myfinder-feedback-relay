// Cloudflare Durable Object（SQLite 事务）实现支持者 VIP QQ 群单权威注册表。
// 采用标准 class 形态（不静态导入 cloudflare:workers），兼顾 Cloudflare Workers 与 Node.js 离线单测导入。
import { initQqVipSchema, runQqVipOp } from "./qq_vip_logic.js";

const VALID_OPS = new Set(["issue", "reserve", "commit", "release", "member_status", "offline_2fa_sync", "admin_lookup", "admin_rebind", "admin_revoke"]);

function jsonResp(status, body) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" },
  });
}

export class QqVipRegistry {
  constructor(ctx, env) {
    this.ctx = ctx;
    this.env = env;
    this.ctx.blockConcurrencyWhile(async () => {
      initQqVipSchema(this.ctx.storage.sql);
    });
  }

  async fetch(request) {
    if (request.method !== "POST") return jsonResp(405, { ok: false, status: 405, code: "invalid" });
    const url = new URL(request.url);
    if (!url.pathname.startsWith("/op/")) return jsonResp(404, { ok: false, status: 404, code: "invalid" });
    const op = url.pathname.slice(4);
    if (!VALID_OPS.has(op)) return jsonResp(404, { ok: false, status: 404, code: "unknown_op" });

    let args;
    try {
      args = await request.json();
    } catch {
      return jsonResp(400, { ok: false, status: 400, code: "invalid" });
    }
    if (!args || typeof args !== "object" || Array.isArray(args)) {
      return jsonResp(400, { ok: false, status: 400, code: "invalid" });
    }

    const result = this.ctx.storage.transactionSync(() => {
      return runQqVipOp(this.ctx.storage.sql, op, args, { nowMs: Date.now() });
    });
    return jsonResp(result.status || 200, result);
  }
}
