// MyFinder 支持者 VIP QQ 群一次性进群短码与权益绑定核心逻辑。
// 同一套业务规则同时供 Cloudflare Durable Object (SQLite) 与 Node 离线单测复用。

export const QQ_NUMBER_RE = /^[1-9][0-9]{4,11}$/;
export const QQ_JOIN_CODE_RE = /^MFQQ-[ABCDEFGHJKMNPQRSTUVWXYZ23456789]{10}$/;
export const OFFLINE_2FA_TAG_RE = /^[SCF][0-9A-F]{10}$/;
export const QQ_VIP_ELIGIBLE_TIERS = new Set(["supporter", "coffee", "founder"]);

export function deriveOfflineTagFromHash(tokenHash, tier) {
  const cleanHash = String(tokenHash || "").trim().toUpperCase();
  if (!/^[0-9A-F]{10,}$/.test(cleanHash)) return "";
  const t = String(tier || "").trim().toLowerCase();
  const prefix = t === "founder" ? "F" : (t === "coffee" ? "C" : "S");
  return `${prefix}${cleanHash.slice(0, 10)}`;
}
export const DEFAULT_QQ_VIP_CODE_TTL_SECONDS = 1800; // 30 分钟
export const QQ_VIP_RESERVATION_TTL_MS = 5 * 60 * 1000; // 5 分钟预留保护窗口
export const QQ_VIP_AUDIT_MAX_ROWS = 5000;
const CODE_ALPHABET = "ABCDEFGHJKMNPQRSTUVWXYZ23456789";

export function tierLabelFor(tier) {
  const norm = String(tier || "").trim().toLowerCase();
  if (norm === "founder") return "核心赞助者";
  if (norm === "coffee") return "咖啡支持者";
  return "项目支持者";
}

function tierRankFor(tier) {
  const norm = String(tier || "").trim().toLowerCase();
  if (norm === "founder") return 3;
  if (norm === "coffee") return 2;
  if (norm === "supporter") return 1;
  return 0;
}

const QQ_VIP_COMMIT_RESERVATION_MAX_MS = 24 * 60 * 60 * 1000;

function formatCandidate(r) {
  return {
    entitlementId: r.entitlement_id,
    maskedQq: maskQq(r.qq_number),
    nick: r.nick,
    tier: r.tier,
    tierLabel: tierLabelFor(r.tier),
    revokedAt: r.revoked_at || null,
  };
}

export function resolveEntitlementId({ tokenId, tokenHash }) {
  const cleanJti = typeof tokenId === "string" ? tokenId.trim() : "";
  if (cleanJti) return `jti:${cleanJti}`;
  return `sha:${String(tokenHash || "").trim().toLowerCase()}`;
}

export function maskQq(qq) {
  const s = String(qq || "").trim();
  if (!QQ_NUMBER_RE.test(s)) return "***";
  if (s.length <= 6) return `${s.slice(0, 2)}${"*".repeat(s.length - 3)}${s.slice(-1)}`;
  return `${s.slice(0, 3)}${"*".repeat(s.length - 5)}${s.slice(-2)}`;
}

export function maskJoinCode(code) {
  const s = String(code || "").trim().toUpperCase();
  if (!s.startsWith("MFQQ-") || s.length < 9) return "MFQQ-****";
  return `${s.slice(0, 9)}******`;
}

export function generateJoinCode(rngBytes) {
  const bytes = typeof rngBytes === "function"
    ? rngBytes(10)
    : (() => {
        const buf = new Uint8Array(10);
        globalThis.crypto.getRandomValues(buf);
        return buf;
      })();
  if (!bytes || bytes.length < 10) throw new Error("invalid_rng");
  let out = "MFQQ-";
  for (let i = 0; i < 10; i++) {
    out += CODE_ALPHABET[bytes[i] % CODE_ALPHABET.length];
  }
  return out;
}

export function normalizeCodeInput(raw) {
  if (typeof raw !== "string") return "";
  return raw.trim().toUpperCase();
}

export function isRevokedHash(tokenHash, revoked) {
  if (!revoked || typeof tokenHash !== "string") return false;
  const norm = tokenHash.trim().toLowerCase();
  if (!norm) return false;
  if (revoked instanceof Set) return revoked.has(norm);
  if (Array.isArray(revoked)) return revoked.some((h) => String(h).trim().toLowerCase() === norm);
  const full = revoked.fullSet;
  if (full instanceof Set && full.has(norm)) return true;
  if (Array.isArray(full) && full.some((h) => String(h).trim().toLowerCase() === norm)) return true;
  const prefixes = revoked.prefixSet;
  if (prefixes instanceof Set || Array.isArray(prefixes)) {
    for (const prefix of prefixes) {
      const clean = String(prefix || "").trim().toLowerCase();
      if (clean && norm.startsWith(clean)) return true;
    }
  }
  return false;
}

function clampTtlSeconds(raw) {
  const n = Number(raw);
  if (!Number.isSafeInteger(n) || n < 60 || n > 86400) return DEFAULT_QQ_VIP_CODE_TTL_SECONDS;
  return n;
}

function cleanNick(raw) {
  return String(raw || "")
    .replace(/[\u0000-\u001f\u007f-\u009f\u200e\u200f\u061c\u202a-\u202e\u2066-\u2069]/g, "")
    .trim()
    .slice(0, 64);
}

function cleanFlag(raw) {
  return String(raw || "")
    .replace(/[\u0000-\u001f\u007f-\u009f]/g, "")
    .trim()
    .slice(0, 128);
}

function parseMs(iso) {
  if (typeof iso !== "string") return NaN;
  return Date.parse(iso);
}

function appendAuditRow(insertAudit, { atIso, action, entitlementId, qqNumber, code, flag, detail }) {
  insertAudit({
    atIso,
    action: String(action || "").slice(0, 32),
    entitlementId: String(entitlementId || "").slice(0, 80),
    qqMasked: qqNumber ? maskQq(qqNumber) : "",
    codePrefix: code ? maskJoinCode(code) : "",
    flagHash: flag ? String(flag).slice(0, 64) : "",
    detail: String(detail || "").slice(0, 120),
  });
}

// 初始化 Durable Object SQLite 表结构（兼容老库平滑增加 revoked_at 列）
export function initQqVipSchema(sql) {
  sql.exec(`
    CREATE TABLE IF NOT EXISTS entitlement_bindings (
      entitlement_id TEXT PRIMARY KEY,
      token_hash TEXT NOT NULL,
      qq_number TEXT NOT NULL,
      nick TEXT NOT NULL,
      tier TEXT NOT NULL,
      join_count INTEGER NOT NULL DEFAULT 0,
      bound_at TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      last_joined_at TEXT,
      revoked_at TEXT,
      offline_tag TEXT
    );
    CREATE TABLE IF NOT EXISTS offline_2fa_sync_events (
      event_key TEXT PRIMARY KEY,
      tag TEXT NOT NULL,
      qq_number TEXT NOT NULL,
      synced_at TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS join_codes (
      code TEXT PRIMARY KEY,
      entitlement_id TEXT NOT NULL,
      token_hash TEXT NOT NULL,
      qq_number TEXT NOT NULL,
      nick TEXT NOT NULL,
      tier TEXT NOT NULL,
      status TEXT NOT NULL,
      reservation_id TEXT,
      reserved_at TEXT,
      created_at TEXT NOT NULL,
      expires_at TEXT NOT NULL,
      committed_at TEXT
    );
    CREATE INDEX IF NOT EXISTS idx_join_codes_entitlement ON join_codes(entitlement_id);
    CREATE TABLE IF NOT EXISTS join_audit (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      at TEXT NOT NULL,
      action TEXT NOT NULL,
      entitlement_id TEXT NOT NULL,
      qq_masked TEXT NOT NULL,
      code_prefix TEXT NOT NULL,
      flag_ref TEXT NOT NULL,
      detail TEXT NOT NULL
    );
  `);
  const cols = allRows(sql.exec(`PRAGMA table_info(entitlement_bindings)`));
  if (!cols.some((c) => c && c.name === "revoked_at")) {
    sql.exec(`ALTER TABLE entitlement_bindings ADD COLUMN revoked_at TEXT`);
  }
  if (!cols.some((c) => c && c.name === "offline_tag")) {
    sql.exec(`ALTER TABLE entitlement_bindings ADD COLUMN offline_tag TEXT`);
  }
}

function firstRow(cursor) {
  const rows = typeof cursor.toArray === "function" ? cursor.toArray() : Array.from(cursor);
  return rows.length > 0 ? rows[0] : null;
}

function allRows(cursor) {
  return typeof cursor.toArray === "function" ? cursor.toArray() : Array.from(cursor);
}

// 统一在单个 SQLite 同步事务内执行所有读写操作
export function runQqVipOp(sql, op, args = {}, { nowMs = Date.now(), rngBytes } = {}) {
  const nowIso = new Date(nowMs).toISOString();
  const insertAudit = (row) => {
    sql.exec(
      `INSERT INTO join_audit (at, action, entitlement_id, qq_masked, code_prefix, flag_ref, detail)
       VALUES (?, ?, ?, ?, ?, ?, ?)`,
      row.atIso, row.action, row.entitlementId, row.qqMasked, row.codePrefix, row.flagHash, row.detail,
    );
    sql.exec(
      `DELETE FROM join_audit WHERE id <= (SELECT COALESCE(MAX(id), 0) - ? FROM join_audit)`,
      QQ_VIP_AUDIT_MAX_ROWS,
    );
  };

  if (op === "issue") {
    const entitlementId = String(args.entitlementId || "").trim();
    const tokenHash = String(args.tokenHash || "").trim().toLowerCase();
    const qqNumber = String(args.qqNumber || "").trim();
    const nick = cleanNick(args.nick);
    const tier = String(args.tier || "").trim().toLowerCase();
    const ttlSeconds = clampTtlSeconds(args.ttlSeconds);

    if (!entitlementId || !/^[0-9a-f]{64}$/.test(tokenHash) || !QQ_NUMBER_RE.test(qqNumber) || !nick || !QQ_VIP_ELIGIBLE_TIERS.has(tier)) {
      return { ok: false, status: 400, code: "invalid" };
    }

    const offlineTag = deriveOfflineTagFromHash(tokenHash, tier);
    const offlinePlaceholderId = offlineTag ? `tag:${offlineTag}` : "";
    const offlinePlaceholder = offlinePlaceholderId
      ? firstRow(sql.exec(
          `SELECT entitlement_id, token_hash, qq_number, nick, tier, join_count, bound_at, last_joined_at, revoked_at, offline_tag
           FROM entitlement_bindings WHERE entitlement_id = ?`,
          offlinePlaceholderId,
        ))
      : null;
    if (offlinePlaceholder) {
      if (offlinePlaceholder.revoked_at) {
        appendAuditRow(insertAudit, {
          atIso: nowIso,
          action: "issue_denied_revoked",
          entitlementId,
          qqNumber,
          code: "",
          flag: "",
          detail: "offline_binding_revoked",
        });
        return { ok: false, status: 403, code: "revoked" };
      }
      if (offlinePlaceholder.qq_number !== qqNumber) {
        appendAuditRow(insertAudit, {
          atIso: nowIso,
          action: "issue_denied_offline_bound",
          entitlementId,
          qqNumber,
          code: "",
          flag: "",
          detail: `offline_bound=${maskQq(offlinePlaceholder.qq_number)}`,
        });
        return {
          ok: false,
          status: 403,
          code: "qq_already_bound",
          maskedQq: maskQq(offlinePlaceholder.qq_number),
        };
      }
    }

    const existing = firstRow(sql.exec(
      `SELECT entitlement_id, token_hash, qq_number, nick, tier, join_count, bound_at, last_joined_at, revoked_at, offline_tag
       FROM entitlement_bindings WHERE entitlement_id = ?`,
      entitlementId,
    ));

    let alreadyBound = false;
    let reboundBeforeJoin = false;
    if (existing) {
      if (existing.revoked_at) {
        appendAuditRow(insertAudit, {
          atIso: nowIso,
          action: "issue_denied_revoked",
          entitlementId,
          qqNumber,
          code: "",
          flag: "",
          detail: "binding_revoked",
        });
        return { ok: false, status: 403, code: "revoked" };
      }
      const mergedJoinCount = Number(existing.join_count || 0) + (offlinePlaceholder ? Number(offlinePlaceholder.join_count || 0) : 0);
      if (existing.qq_number !== qqNumber) {
        // P1-7: 成功入群前（join_count=0 且无有效预留）允许用户自助更正填错的 QQ。
        const existingReserved = allRows(sql.exec(
          `SELECT code, status, reserved_at, expires_at FROM join_codes
           WHERE entitlement_id = ? AND status IN ('active', 'reserved')`,
          entitlementId,
        ));
        const hasLiveReservation = existingReserved.some((r) => {
          if (r.status !== "reserved") return false;
          const resAt = parseMs(r.reserved_at);
          const expAt = parseMs(r.expires_at);
          return Number.isFinite(resAt) && nowMs - resAt < QQ_VIP_RESERVATION_TTL_MS && Number.isFinite(expAt) && nowMs < expAt;
        });
        if (mergedJoinCount === 0 && !hasLiveReservation) {
          reboundBeforeJoin = true;
          sql.exec(
            `UPDATE entitlement_bindings
             SET token_hash = ?, qq_number = ?, nick = ?, tier = ?, offline_tag = ?, updated_at = ?
             WHERE entitlement_id = ?`,
            tokenHash, qqNumber, nick, tier, offlineTag || existing.offline_tag || null, nowIso, entitlementId,
          );
          appendAuditRow(insertAudit, {
            atIso: nowIso,
            action: "issue_rebind_before_join",
            entitlementId,
            qqNumber,
            code: "",
            flag: "",
            detail: `from=${maskQq(existing.qq_number)} tier=${tier}`,
          });
        } else {
          appendAuditRow(insertAudit, {
            atIso: nowIso,
            action: "issue_denied_bound",
            entitlementId,
            qqNumber,
            code: "",
            flag: "",
            detail: `already_bound=${maskQq(existing.qq_number)}`,
          });
          return {
            ok: false,
            status: 403,
            code: "qq_already_bound",
            maskedQq: maskQq(existing.qq_number),
          };
        }
      } else {
        alreadyBound = true;
        sql.exec(
          `UPDATE entitlement_bindings
           SET token_hash = ?, nick = ?, tier = ?, offline_tag = ?, updated_at = ?
           WHERE entitlement_id = ?`,
          tokenHash, nick, tier, offlineTag || existing.offline_tag || null, nowIso, entitlementId,
        );
      }
      if (offlinePlaceholder && offlinePlaceholder.qq_number === qqNumber) {
        const mergedLastJoined = existing.last_joined_at || offlinePlaceholder.last_joined_at || null;
        sql.exec(
          `UPDATE entitlement_bindings
           SET join_count = ?, last_joined_at = ?, offline_tag = ?, updated_at = ?
           WHERE entitlement_id = ?`,
          mergedJoinCount, mergedLastJoined, offlineTag, nowIso, entitlementId,
        );
        sql.exec(`DELETE FROM entitlement_bindings WHERE entitlement_id = ?`, offlinePlaceholderId);
      }
    } else if (offlinePlaceholder && offlinePlaceholder.qq_number === qqNumber) {
      alreadyBound = true;
      sql.exec(
        `INSERT INTO entitlement_bindings (entitlement_id, token_hash, qq_number, nick, tier, join_count, bound_at, updated_at, last_joined_at, offline_tag)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        entitlementId, tokenHash, qqNumber, nick, tier,
        Number(offlinePlaceholder.join_count || 0),
        offlinePlaceholder.bound_at || nowIso,
        nowIso,
        offlinePlaceholder.last_joined_at || null,
        offlineTag,
      );
      sql.exec(`DELETE FROM entitlement_bindings WHERE entitlement_id = ?`, offlinePlaceholderId);
    } else {
      sql.exec(
        `INSERT INTO entitlement_bindings (entitlement_id, token_hash, qq_number, nick, tier, join_count, bound_at, updated_at, last_joined_at, offline_tag)
         VALUES (?, ?, ?, ?, ?, 0, ?, ?, NULL, ?)`,
        entitlementId, tokenHash, qqNumber, nick, tier, nowIso, nowIso, offlineTag || null,
      );
    }

    // 清理超期预留与废止旧活跃短码
    const staleRows = allRows(sql.exec(
      `SELECT code, status, reserved_at, expires_at FROM join_codes
       WHERE entitlement_id = ? AND status IN ('active', 'reserved')`,
      entitlementId,
    ));
    for (const row of staleRows) {
      if (row.status === "active") {
        sql.exec(`UPDATE join_codes SET status = 'superseded' WHERE code = ?`, row.code);
      } else if (row.status === "reserved") {
        const resAt = parseMs(row.reserved_at);
        const expAt = parseMs(row.expires_at);
        if (!Number.isFinite(resAt) || nowMs - resAt >= QQ_VIP_RESERVATION_TTL_MS || !Number.isFinite(expAt) || nowMs >= expAt) {
          sql.exec(`UPDATE join_codes SET status = 'expired' WHERE code = ?`, row.code);
        }
      }
    }

    // 签发唯一短码（极低概率碰撞则重试）
    let joinCode = "";
    for (let attempt = 0; attempt < 6; attempt++) {
      const cand = generateJoinCode(rngBytes);
      const dup = firstRow(sql.exec(`SELECT code FROM join_codes WHERE code = ?`, cand));
      if (!dup) {
        joinCode = cand;
        break;
      }
    }
    if (!joinCode) return { ok: false, status: 503, code: "code_generation_failed" };

    const expiresAt = new Date(nowMs + ttlSeconds * 1000).toISOString();
    sql.exec(
      `INSERT INTO join_codes (code, entitlement_id, token_hash, qq_number, nick, tier, status, reservation_id, reserved_at, created_at, expires_at, committed_at)
       VALUES (?, ?, ?, ?, ?, ?, 'active', NULL, NULL, ?, ?, NULL)`,
      joinCode, entitlementId, tokenHash, qqNumber, nick, tier, nowIso, expiresAt,
    );

    appendAuditRow(insertAudit, {
      atIso: nowIso,
      action: alreadyBound ? "issue_reused_qq" : "issue_first_bind",
      entitlementId,
      qqNumber,
      code: joinCode,
      flag: "",
      detail: `tier=${tier}`,
    });

    return {
      ok: true,
      status: 200,
      entitlementId,
      joinCode,
      qqNumber,
      nick,
      tier,
      tierLabel: tierLabelFor(tier),
      expiresAt,
      ttlSeconds,
      alreadyBound,
      reboundBeforeJoin,
    };
  }

  if (op === "reserve") {
    const code = normalizeCodeInput(args.code);
    const qqNumber = String(args.qqNumber || "").trim();
    const flag = cleanFlag(args.flag);
    const revokedSet = args.revokedHashes;

    if (!QQ_JOIN_CODE_RE.test(code) || !QQ_NUMBER_RE.test(qqNumber) || !flag) {
      return { ok: false, status: 400, code: "invalid" };
    }

    const row = firstRow(sql.exec(
      `SELECT code, entitlement_id, token_hash, qq_number, nick, tier, status, reservation_id, reserved_at, expires_at
       FROM join_codes WHERE code = ?`,
      code,
    ));
    if (!row) {
      appendAuditRow(insertAudit, { atIso: nowIso, action: "reserve_not_found", entitlementId: "", qqNumber, code, flag, detail: "not_found" });
      return { ok: false, status: 404, code: "code_not_found" };
    }

    if (isRevokedHash(row.token_hash, revokedSet)) {
      sql.exec(`UPDATE join_codes SET status = 'revoked', reservation_id = NULL WHERE code = ?`, code);
      appendAuditRow(insertAudit, { atIso: nowIso, action: "reserve_revoked", entitlementId: row.entitlement_id, qqNumber, code, flag, detail: "revoked" });
      return { ok: false, status: 403, code: "revoked" };
    }

    const bindRow = firstRow(sql.exec(
      `SELECT revoked_at FROM entitlement_bindings WHERE entitlement_id = ?`,
      row.entitlement_id,
    ));
    if (bindRow && bindRow.revoked_at) {
      sql.exec(`UPDATE join_codes SET status = 'revoked', reservation_id = NULL WHERE code = ?`, code);
      appendAuditRow(insertAudit, { atIso: nowIso, action: "reserve_binding_revoked", entitlementId: row.entitlement_id, qqNumber, code, flag, detail: "binding_revoked" });
      return { ok: false, status: 403, code: "revoked" };
    }

    if (row.qq_number !== qqNumber) {
      appendAuditRow(insertAudit, { atIso: nowIso, action: "reserve_qq_mismatch", entitlementId: row.entitlement_id, qqNumber, code, flag, detail: "qq_mismatch" });
      return { ok: false, status: 403, code: "qq_mismatch" };
    }

    if (row.status === "superseded") {
      return { ok: false, status: 409, code: "code_superseded" };
    }
    if (row.status === "committed") {
      return { ok: false, status: 409, code: "code_used" };
    }
    if (row.status === "revoked") {
      return { ok: false, status: 403, code: "revoked" };
    }

    const expMs = parseMs(row.expires_at);
    if (row.status === "expired" || !Number.isFinite(expMs) || nowMs >= expMs) {
      sql.exec(`UPDATE join_codes SET status = 'expired', reservation_id = NULL WHERE code = ?`, code);
      return { ok: false, status: 410, code: "code_expired" };
    }

    if (row.status === "reserved") {
      if (row.reservation_id === flag) {
        return {
          ok: true,
          status: 200,
          idempotent: true,
          entitlementId: row.entitlement_id,
          qqNumber: row.qq_number,
          nick: row.nick,
          tier: row.tier,
          tierLabel: tierLabelFor(row.tier),
        };
      }
      const resMs = parseMs(row.reserved_at);
      if (Number.isFinite(resMs) && nowMs - resMs < QQ_VIP_RESERVATION_TTL_MS) {
        return { ok: false, status: 409, code: "code_in_use" };
      }
    }

    sql.exec(
      `UPDATE join_codes SET status = 'reserved', reservation_id = ?, reserved_at = ? WHERE code = ?`,
      flag, nowIso, code,
    );
    appendAuditRow(insertAudit, {
      atIso: nowIso,
      action: "reserve_ok",
      entitlementId: row.entitlement_id,
      qqNumber,
      code,
      flag,
      detail: `tier=${row.tier}`,
    });

    return {
      ok: true,
      status: 200,
      idempotent: false,
      entitlementId: row.entitlement_id,
      qqNumber: row.qq_number,
      nick: row.nick,
      tier: row.tier,
      tierLabel: tierLabelFor(row.tier),
    };
  }

  if (op === "commit") {
    const code = normalizeCodeInput(args.code);
    const qqNumber = String(args.qqNumber || "").trim();
    const flag = cleanFlag(args.flag);

    if (!QQ_JOIN_CODE_RE.test(code) || !QQ_NUMBER_RE.test(qqNumber) || !flag) {
      return { ok: false, status: 400, code: "invalid" };
    }

    const row = firstRow(sql.exec(
      `SELECT code, entitlement_id, qq_number, nick, tier, status, reservation_id, reserved_at FROM join_codes WHERE code = ?`,
      code,
    ));
    if (!row) return { ok: false, status: 404, code: "code_not_found" };
    if (row.qq_number !== qqNumber) return { ok: false, status: 403, code: "qq_mismatch" };

    if (row.status === "committed" && row.reservation_id === flag) {
      const b = firstRow(sql.exec(`SELECT join_count FROM entitlement_bindings WHERE entitlement_id = ?`, row.entitlement_id));
      return {
        ok: true,
        status: 200,
        idempotent: true,
        entitlementId: row.entitlement_id,
        joinCount: b ? Number(b.join_count) : 1,
      };
    }

    const bindCheck = firstRow(sql.exec(
      `SELECT revoked_at FROM entitlement_bindings WHERE entitlement_id = ?`,
      row.entitlement_id,
    ));
    if (row.status === "revoked" || (bindCheck && bindCheck.revoked_at)) {
      sql.exec(`UPDATE join_codes SET status = 'revoked', reservation_id = NULL WHERE code = ?`, code);
      return { ok: false, status: 403, code: "revoked" };
    }

    const canRecoverExpiredReservation = row.status === "expired" && row.reservation_id === flag;
    if ((!canRecoverExpiredReservation && row.status !== "reserved") || row.reservation_id !== flag) {
      return { ok: false, status: 409, code: "reservation_mismatch" };
    }
    const resMs = parseMs(row.reserved_at);
    if (!Number.isFinite(resMs) || nowMs - resMs >= QQ_VIP_COMMIT_RESERVATION_MAX_MS) {
      sql.exec(`UPDATE join_codes SET status = 'expired', reservation_id = NULL WHERE code = ?`, code);
      return { ok: false, status: 410, code: "code_expired" };
    }

    sql.exec(`UPDATE join_codes SET status = 'committed', committed_at = ? WHERE code = ?`, nowIso, code);
    sql.exec(
      `UPDATE entitlement_bindings SET join_count = join_count + 1, last_joined_at = ?, updated_at = ? WHERE entitlement_id = ?`,
      nowIso, nowIso, row.entitlement_id,
    );
    const b = firstRow(sql.exec(`SELECT join_count FROM entitlement_bindings WHERE entitlement_id = ?`, row.entitlement_id));
    appendAuditRow(insertAudit, {
      atIso: nowIso,
      action: "commit_ok",
      entitlementId: row.entitlement_id,
      qqNumber,
      code,
      flag,
      detail: `join_count=${b ? Number(b.join_count) : 1}`,
    });

    return {
      ok: true,
      status: 200,
      idempotent: false,
      entitlementId: row.entitlement_id,
      joinCount: b ? Number(b.join_count) : 1,
    };
  }

  if (op === "release") {
    const code = normalizeCodeInput(args.code);
    const qqNumber = String(args.qqNumber || "").trim();
    const flag = cleanFlag(args.flag);
    const reason = cleanNick(args.reason || "released").slice(0, 64);

    if (!QQ_JOIN_CODE_RE.test(code) || !QQ_NUMBER_RE.test(qqNumber) || !flag) {
      return { ok: false, status: 400, code: "invalid" };
    }

    const row = firstRow(sql.exec(
      `SELECT code, entitlement_id, qq_number, status, reservation_id, created_at, expires_at FROM join_codes WHERE code = ?`,
      code,
    ));
    if (!row) return { ok: false, status: 404, code: "code_not_found" };
    if (row.qq_number !== qqNumber) return { ok: false, status: 403, code: "qq_mismatch" };

    if (row.status !== "reserved" || row.reservation_id !== flag) {
      return { ok: true, status: 200, released: false, currentStatus: row.status };
    }

    // P1-10: 释放时若权益已吊销/已换绑/已签发更新的口令，绝不将旧码复活为 active。
    const bindRow = firstRow(sql.exec(
      `SELECT qq_number, revoked_at FROM entitlement_bindings WHERE entitlement_id = ?`,
      row.entitlement_id,
    ));
    let nextStatus;
    if (bindRow && bindRow.revoked_at) {
      nextStatus = "revoked";
    } else if (bindRow && bindRow.qq_number !== row.qq_number) {
      nextStatus = "superseded";
    } else {
      const siblings = allRows(sql.exec(
        `SELECT code, status, created_at FROM join_codes
         WHERE entitlement_id = ? AND status IN ('active', 'reserved', 'committed')`,
        row.entitlement_id,
      ));
      const rowCreatedMs = parseMs(row.created_at);
      const hasNewer = siblings.some((s) => s.code !== row.code && Number.isFinite(parseMs(s.created_at)) && parseMs(s.created_at) >= rowCreatedMs);
      if (hasNewer) {
        nextStatus = "superseded";
      } else {
        const expMs = parseMs(row.expires_at);
        nextStatus = Number.isFinite(expMs) && nowMs < expMs ? "active" : "expired";
      }
    }
    sql.exec(
      `UPDATE join_codes SET status = ?, reservation_id = NULL, reserved_at = NULL WHERE code = ?`,
      nextStatus, code,
    );
    appendAuditRow(insertAudit, {
      atIso: nowIso,
      action: "release_ok",
      entitlementId: row.entitlement_id,
      qqNumber,
      code,
      flag,
      detail: `next=${nextStatus} reason=${reason}`,
    });

    return { ok: true, status: 200, released: true, currentStatus: nextStatus };
  }

  if (op === "member_status") {
    const qqNumber = String(args.qqNumber || "").trim();
    const revokedSet = args.revokedHashes;
    if (!QQ_NUMBER_RE.test(qqNumber)) {
      return { ok: false, status: 400, code: "invalid" };
    }
    const rows = allRows(sql.exec(
      `SELECT entitlement_id, token_hash, qq_number, nick, tier, join_count, bound_at, last_joined_at, revoked_at
       FROM entitlement_bindings WHERE qq_number = ?`,
      qqNumber,
    ));
    if (rows.length === 0) {
      return {
        ok: true,
        status: 200,
        found: false,
        active: false,
        allRevoked: false,
        activeCount: 0,
        tier: "",
        tierLabel: "",
        nick: "",
        entitlementId: "",
      };
    }
    const activeRows = rows.filter((r) => !r.revoked_at && !isRevokedHash(r.token_hash, revokedSet));
    if (activeRows.length === 0) {
      return {
        ok: true,
        status: 200,
        found: true,
        active: false,
        allRevoked: true,
        activeCount: 0,
        tier: "",
        tierLabel: "",
        nick: rows[0].nick || "",
        entitlementId: rows[0].entitlement_id,
      };
    }
    activeRows.sort((a, b) => {
      const rankDiff = tierRankFor(b.tier) - tierRankFor(a.tier);
      if (rankDiff !== 0) return rankDiff;
      return String(b.bound_at || "").localeCompare(String(a.bound_at || ""));
    });
    const best = activeRows[0];
    return {
      ok: true,
      status: 200,
      found: true,
      active: true,
      allRevoked: false,
      activeCount: activeRows.length,
      tier: best.tier,
      tierLabel: tierLabelFor(best.tier),
      nick: best.nick || "",
      entitlementId: best.entitlement_id,
    };
  }

  if (op === "admin_lookup") {
    const rawQuery = String(args.query || "").trim();
    if (!rawQuery || rawQuery.length > 80) {
      return { ok: false, status: 400, code: "invalid" };
    }
    const likeQuery = `%${rawQuery.toLowerCase()}%`;
    const rows = allRows(sql.exec(
      `SELECT entitlement_id, token_hash, qq_number, nick, tier, join_count, bound_at, updated_at, last_joined_at, revoked_at, offline_tag
       FROM entitlement_bindings
       WHERE entitlement_id = ? OR qq_number = ? OR lower(nick) LIKE ?
       ORDER BY updated_at DESC
       LIMIT 20`,
      rawQuery, rawQuery, likeQuery,
    ));
    return {
      ok: true,
      status: 200,
      items: rows.map((r) => ({
        entitlementId: r.entitlement_id,
        qqNumber: r.qq_number,
        maskedQq: maskQq(r.qq_number),
        nick: r.nick,
        tier: r.tier,
        tierLabel: tierLabelFor(r.tier),
        joinCount: Number(r.join_count || 0),
        boundAt: r.bound_at || null,
        updatedAt: r.updated_at || null,
        lastJoinedAt: r.last_joined_at || null,
        revokedAt: r.revoked_at || null,
        offlineTag: r.offline_tag || (r.token_hash ? deriveOfflineTagFromHash(r.token_hash, r.tier) : ""),
      })),
    };
  }

  if (op === "offline_2fa_sync") {
    const tag = String(args.tag || "").trim().toUpperCase();
    const qqNumber = String(args.qqNumber || "").trim();
    const tier = String(args.tier || "").trim().toLowerCase();
    const eventKey = cleanFlag(args.eventKey);
    const slot = Number(args.slot);
    const revokedSet = args.revokedHashes;
    if (!OFFLINE_2FA_TAG_RE.test(tag) || !QQ_NUMBER_RE.test(qqNumber) || !QQ_VIP_ELIGIBLE_TIERS.has(tier)
        || !eventKey || !Number.isSafeInteger(slot) || slot <= 0) {
      return { ok: false, status: 400, code: "invalid" };
    }
    const seen = firstRow(sql.exec(`SELECT event_key, tag, qq_number FROM offline_2fa_sync_events WHERE event_key = ?`, eventKey));
    if (seen) {
      return { ok: true, status: 200, idempotent: true, tag: seen.tag, qqNumber: seen.qq_number };
    }
    const hashPrefix = tag.slice(1).toLowerCase();
    const placeholderId = `tag:${tag}`;
    const target = firstRow(sql.exec(
      `SELECT entitlement_id, token_hash, qq_number, nick, tier, join_count, bound_at, last_joined_at, revoked_at, offline_tag
       FROM entitlement_bindings
       WHERE offline_tag = ? OR entitlement_id = ? OR (token_hash != '' AND lower(substr(token_hash, 1, 10)) = ?)
       ORDER BY CASE WHEN entitlement_id = ? THEN 1 ELSE 0 END ASC
       LIMIT 1`,
      tag, placeholderId, hashPrefix, placeholderId,
    ));
    if (target) {
      if (target.revoked_at || (target.token_hash && isRevokedHash(target.token_hash, revokedSet))) {
        return { ok: false, status: 403, code: "revoked" };
      }
      if (target.qq_number !== qqNumber) {
        appendAuditRow(insertAudit, {
          atIso: nowIso,
          action: "offline_2fa_sync_conflict",
          entitlementId: target.entitlement_id,
          qqNumber,
          code: "",
          flag: eventKey,
          detail: `bound=${maskQq(target.qq_number)} tag=${tag}`,
        });
        return { ok: false, status: 409, code: "qq_already_bound", maskedQq: maskQq(target.qq_number) };
      }
      const nextCount = Number(target.join_count || 0) + 1;
      sql.exec(
        `INSERT INTO offline_2fa_sync_events (event_key, tag, qq_number, synced_at) VALUES (?, ?, ?, ?)`,
        eventKey, tag, qqNumber, nowIso,
      );
      sql.exec(
        `UPDATE entitlement_bindings
         SET offline_tag = ?, join_count = ?, last_joined_at = ?, updated_at = ?
         WHERE entitlement_id = ?`,
        tag, nextCount, nowIso, nowIso, target.entitlement_id,
      );
      appendAuditRow(insertAudit, {
        atIso: nowIso,
        action: "offline_2fa_sync_ok",
        entitlementId: target.entitlement_id,
        qqNumber,
        code: "",
        flag: eventKey,
        detail: `tag=${tag} join_count=${nextCount}`,
      });
      return { ok: true, status: 200, entitlementId: target.entitlement_id, tag, qqNumber, joinCount: nextCount };
    }
    sql.exec(
      `INSERT INTO offline_2fa_sync_events (event_key, tag, qq_number, synced_at) VALUES (?, ?, ?, ?)`,
      eventKey, tag, qqNumber, nowIso,
    );
    sql.exec(
      `INSERT INTO entitlement_bindings (entitlement_id, token_hash, qq_number, nick, tier, join_count, bound_at, updated_at, last_joined_at, offline_tag)
       VALUES (?, '', ?, '', ?, 1, ?, ?, ?, ?)`,
      placeholderId, qqNumber, tier, nowIso, nowIso, nowIso, tag,
    );
    appendAuditRow(insertAudit, {
      atIso: nowIso,
      action: "offline_2fa_sync_created",
      entitlementId: placeholderId,
      qqNumber,
      code: "",
      flag: eventKey,
      detail: `tag=${tag} tier=${tier}`,
    });
    return { ok: true, status: 200, entitlementId: placeholderId, tag, qqNumber, joinCount: 1 };
  }

  if (op === "admin_rebind") {
    const entitlementId = String(args.entitlementId || "").trim();
    const oldQqNumber = String(args.oldQqNumber || "").trim();
    const newQqNumber = String(args.newQqNumber || "").trim();
    if (!QQ_NUMBER_RE.test(newQqNumber) || (!entitlementId && !QQ_NUMBER_RE.test(oldQqNumber))) {
      return { ok: false, status: 400, code: "invalid" };
    }
    const matches = entitlementId
      ? allRows(sql.exec(
          `SELECT entitlement_id, token_hash, qq_number, nick, tier, join_count, bound_at, last_joined_at, revoked_at, offline_tag
           FROM entitlement_bindings WHERE entitlement_id = ?`,
          entitlementId,
        ))
      : allRows(sql.exec(
          `SELECT entitlement_id, token_hash, qq_number, nick, tier, join_count, bound_at, last_joined_at, revoked_at, offline_tag
           FROM entitlement_bindings WHERE qq_number = ?`,
          oldQqNumber,
        ));
    if (matches.length === 0) return { ok: false, status: 404, code: "binding_not_found" };
    if (matches.length > 1) return { ok: false, status: 409, code: "ambiguous_target", candidates: matches.map(formatCandidate) };
    const target = matches[0];
    if (target.revoked_at) return { ok: false, status: 403, code: "revoked" };
    const targetOfflineTag = target.offline_tag || (target.token_hash ? deriveOfflineTagFromHash(target.token_hash, target.tier) : "");
    if (target.qq_number === newQqNumber) {
      return {
        ok: true,
        status: 200,
        idempotent: true,
        entitlementId: target.entitlement_id,
        offlineTag: targetOfflineTag,
        oldMaskedQq: maskQq(target.qq_number),
        newQqNumber,
        newMaskedQq: maskQq(newQqNumber),
        nick: target.nick,
        tier: target.tier,
        tierLabel: tierLabelFor(target.tier),
      };
    }
    if (entitlementId && oldQqNumber && target.qq_number !== oldQqNumber) {
      return { ok: false, status: 409, code: "qq_mismatch", maskedQq: maskQq(target.qq_number) };
    }

    sql.exec(
      `UPDATE entitlement_bindings SET qq_number = ?, updated_at = ? WHERE entitlement_id = ?`,
      newQqNumber, nowIso, target.entitlement_id,
    );
    sql.exec(
      `UPDATE join_codes SET status = 'superseded', reservation_id = NULL, reserved_at = NULL
       WHERE entitlement_id = ? AND status IN ('active', 'reserved')`,
      target.entitlement_id,
    );
    appendAuditRow(insertAudit, {
      atIso: nowIso,
      action: "admin_rebind",
      entitlementId: target.entitlement_id,
      qqNumber: newQqNumber,
      code: "",
      flag: "",
      detail: `from=${maskQq(target.qq_number)}`,
    });
    return {
      ok: true,
      status: 200,
      entitlementId: target.entitlement_id,
      offlineTag: targetOfflineTag,
      oldMaskedQq: maskQq(target.qq_number),
      newQqNumber,
      newMaskedQq: maskQq(newQqNumber),
      nick: target.nick,
      tier: target.tier,
      tierLabel: tierLabelFor(target.tier),
    };
  }

  if (op === "admin_revoke") {
    const entitlementId = String(args.entitlementId || "").trim();
    const qqNumber = String(args.qqNumber || "").trim();
    const reason = cleanNick(args.reason || "admin_revoke").slice(0, 64);
    if (!entitlementId && !QQ_NUMBER_RE.test(qqNumber)) {
      return { ok: false, status: 400, code: "invalid" };
    }
    const matches = entitlementId
      ? allRows(sql.exec(
          `SELECT entitlement_id, token_hash, qq_number, nick, tier, revoked_at, offline_tag
           FROM entitlement_bindings WHERE entitlement_id = ?`,
          entitlementId,
        ))
      : allRows(sql.exec(
          `SELECT entitlement_id, token_hash, qq_number, nick, tier, revoked_at, offline_tag
           FROM entitlement_bindings WHERE qq_number = ?`,
          qqNumber,
        ));
    if (matches.length === 0) return { ok: false, status: 404, code: "binding_not_found" };
    if (matches.length > 1) return { ok: false, status: 409, code: "ambiguous_target", candidates: matches.map(formatCandidate) };
    const target = matches[0];
    if (entitlementId && qqNumber && target.qq_number !== qqNumber) {
      return { ok: false, status: 409, code: "qq_mismatch", maskedQq: maskQq(target.qq_number) };
    }
    const targetOfflineTag = target.offline_tag || (target.token_hash ? deriveOfflineTagFromHash(target.token_hash, target.tier) : "");
    if (target.revoked_at) {
      return {
        ok: true,
        status: 200,
        idempotent: true,
        entitlementId: target.entitlement_id,
        tokenHash: target.token_hash || "",
        offlineTag: targetOfflineTag,
        qqNumber: target.qq_number,
        maskedQq: maskQq(target.qq_number),
        nick: target.nick,
        revokedAt: target.revoked_at,
      };
    }
    const revokedAt = nowIso;

    sql.exec(
      `UPDATE entitlement_bindings SET revoked_at = ?, updated_at = ? WHERE entitlement_id = ?`,
      revokedAt, nowIso, target.entitlement_id,
    );
    sql.exec(
      `UPDATE join_codes SET status = 'revoked', reservation_id = NULL, reserved_at = NULL
       WHERE entitlement_id = ? AND status IN ('active', 'reserved')`,
      target.entitlement_id,
    );
    appendAuditRow(insertAudit, {
      atIso: nowIso,
      action: "admin_revoke",
      entitlementId: target.entitlement_id,
      qqNumber: target.qq_number,
      code: "",
      flag: "",
      detail: `reason=${reason}`,
    });
    return {
      ok: true,
      status: 200,
      entitlementId: target.entitlement_id,
      tokenHash: target.token_hash || "",
      offlineTag: targetOfflineTag,
      qqNumber: target.qq_number,
      maskedQq: maskQq(target.qq_number),
      nick: target.nick,
      revokedAt,
    };
  }

  return { ok: false, status: 400, code: "unknown_op" };
}

// 离线单测专用内存存储实现，严格镜像 SQLite 业务语义
export function createInMemoryQqVipStore({ now = Date.now, rngBytes } = {}) {
  const bindings = new Map();
  const codes = new Map();
  const syncEvents = new Map();
  const audit = [];
  let auditSeq = 0;

  const execSqlCompat = {
    exec(query, ...params) {
      const q = query.replace(/\s+/g, " ").trim();
      if (q.startsWith("INSERT INTO join_audit")) {
        audit.push({
          id: ++auditSeq,
          at: params[0],
          action: params[1],
          entitlement_id: params[2],
          qq_masked: params[3],
          code_prefix: params[4],
          flag_ref: params[5],
          detail: params[6],
        });
        return [];
      }
      if (q.startsWith("DELETE FROM join_audit")) {
        const keep = params[0];
        if (audit.length > keep) audit.splice(0, audit.length - keep);
        return [];
      }
      if (q.includes("FROM entitlement_bindings WHERE entitlement_id = ? OR qq_number = ? OR lower(nick) LIKE ?")) {
        const needle = String(params[2] || "").replace(/^%|%$/g, "").toLowerCase();
        return Array.from(bindings.values())
          .filter((r) => r.entitlement_id === params[0] || r.qq_number === params[1] || String(r.nick || "").toLowerCase().includes(needle))
          .sort((a, b) => String(b.updated_at).localeCompare(String(a.updated_at)))
          .slice(0, 20)
          .map((r) => ({ ...r }));
      }
      if (q.includes("FROM offline_2fa_sync_events WHERE event_key = ?")) {
        const row = syncEvents.get(params[0]);
        return row ? [{ ...row }] : [];
      }
      if (q.startsWith("INSERT INTO offline_2fa_sync_events")) {
        syncEvents.set(params[0], { event_key: params[0], tag: params[1], qq_number: params[2], synced_at: params[3] });
        return [];
      }
      if (q.includes("FROM entitlement_bindings WHERE offline_tag = ? OR entitlement_id = ?")) {
        const [tag, placeholderId, hashPrefix] = params;
        const rows = Array.from(bindings.values()).filter((r) =>
          r.offline_tag === tag
          || r.entitlement_id === placeholderId
          || (r.token_hash && String(r.token_hash).toLowerCase().slice(0, 10) === hashPrefix),
        );
        rows.sort((a, b) => (a.entitlement_id === placeholderId ? 1 : 0) - (b.entitlement_id === placeholderId ? 1 : 0));
        return rows.slice(0, 1).map((r) => ({ ...r }));
      }
      if (q.startsWith("DELETE FROM entitlement_bindings WHERE entitlement_id = ?")) {
        bindings.delete(params[0]);
        return [];
      }
      if (q.endsWith("FROM entitlement_bindings WHERE entitlement_id = ?")) {
        const row = bindings.get(params[0]);
        return row ? [{ ...row }] : [];
      }
      if (q.endsWith("FROM entitlement_bindings WHERE qq_number = ?")) {
        return Array.from(bindings.values()).filter((r) => r.qq_number === params[0]).map((r) => ({ ...r }));
      }
      if (q.startsWith("UPDATE entitlement_bindings SET offline_tag = ?, join_count = ?, last_joined_at = ?, updated_at = ?")) {
        const row = bindings.get(params[4]);
        if (row) {
          row.offline_tag = params[0];
          row.join_count = params[1];
          row.last_joined_at = params[2];
          row.updated_at = params[3];
        }
        return [];
      }
      if (q.startsWith("UPDATE entitlement_bindings SET join_count = ?, last_joined_at = ?, offline_tag = ?, updated_at = ?")) {
        const row = bindings.get(params[4]);
        if (row) {
          row.join_count = params[0];
          row.last_joined_at = params[1];
          row.offline_tag = params[2];
          row.updated_at = params[3];
        }
        return [];
      }
      if (q.startsWith("UPDATE entitlement_bindings SET qq_number = ?")) {
        const row = bindings.get(params[2]);
        if (row) {
          row.qq_number = params[0];
          row.updated_at = params[1];
        }
        return [];
      }
      if (q.startsWith("UPDATE entitlement_bindings SET revoked_at = ?")) {
        const row = bindings.get(params[2]);
        if (row) {
          row.revoked_at = params[0];
          row.updated_at = params[1];
        }
        return [];
      }
      if (q.startsWith("UPDATE join_codes SET status = 'superseded', reservation_id = NULL, reserved_at = NULL")) {
        for (const row of codes.values()) {
          if (row.entitlement_id === params[0] && (row.status === "active" || row.status === "reserved")) {
            row.status = "superseded";
            row.reservation_id = null;
            row.reserved_at = null;
          }
        }
        return [];
      }
      if (q.startsWith("UPDATE join_codes SET status = 'revoked', reservation_id = NULL, reserved_at = NULL")) {
        for (const row of codes.values()) {
          if (row.entitlement_id === params[0] && (row.status === "active" || row.status === "reserved")) {
            row.status = "revoked";
            row.reservation_id = null;
            row.reserved_at = null;
          }
        }
        return [];
      }
      if (q.startsWith("UPDATE entitlement_bindings SET token_hash = ?, qq_number = ?, nick = ?, tier = ?, offline_tag = ?")) {
        const row = bindings.get(params[6]);
        if (row) {
          row.token_hash = params[0];
          row.qq_number = params[1];
          row.nick = params[2];
          row.tier = params[3];
          row.offline_tag = params[4];
          row.updated_at = params[5];
        }
        return [];
      }
      if (q.startsWith("UPDATE entitlement_bindings SET token_hash = ?, nick = ?, tier = ?, offline_tag = ?")) {
        const row = bindings.get(params[5]);
        if (row) {
          row.token_hash = params[0];
          row.nick = params[1];
          row.tier = params[2];
          row.offline_tag = params[3];
          row.updated_at = params[4];
        }
        return [];
      }
      if (q.startsWith("UPDATE entitlement_bindings SET token_hash = ?, qq_number = ?")) {
        const row = bindings.get(params[5]);
        if (row) {
          row.token_hash = params[0];
          row.qq_number = params[1];
          row.nick = params[2];
          row.tier = params[3];
          row.updated_at = params[4];
        }
        return [];
      }
      if (q.startsWith("UPDATE entitlement_bindings SET token_hash = ?")) {
        const row = bindings.get(params[4]);
        if (row) {
          row.token_hash = params[0];
          row.nick = params[1];
          row.tier = params[2];
          row.updated_at = params[3];
        }
        return [];
      }
      if (q.startsWith("UPDATE entitlement_bindings SET join_count = join_count + 1")) {
        const row = bindings.get(params[2]);
        if (row) {
          row.join_count += 1;
          row.last_joined_at = params[0];
          row.updated_at = params[1];
        }
        return [];
      }
      if (q.startsWith("INSERT INTO entitlement_bindings (entitlement_id, token_hash, qq_number, nick, tier, join_count, bound_at, updated_at, last_joined_at, offline_tag) VALUES (?, '', ?, '', ?, 1")) {
        bindings.set(params[0], {
          entitlement_id: params[0],
          token_hash: "",
          qq_number: params[1],
          nick: "",
          tier: params[2],
          join_count: 1,
          bound_at: params[3],
          updated_at: params[4],
          last_joined_at: params[5],
          revoked_at: null,
          offline_tag: params[6],
        });
        return [];
      }
      if (q.startsWith("INSERT INTO entitlement_bindings (entitlement_id, token_hash, qq_number, nick, tier, join_count, bound_at, updated_at, last_joined_at, offline_tag) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)")) {
        bindings.set(params[0], {
          entitlement_id: params[0],
          token_hash: params[1],
          qq_number: params[2],
          nick: params[3],
          tier: params[4],
          join_count: params[5],
          bound_at: params[6],
          updated_at: params[7],
          last_joined_at: params[8],
          revoked_at: null,
          offline_tag: params[9],
        });
        return [];
      }
      if (q.startsWith("INSERT INTO entitlement_bindings")) {
        bindings.set(params[0], {
          entitlement_id: params[0],
          token_hash: params[1],
          qq_number: params[2],
          nick: params[3],
          tier: params[4],
          join_count: 0,
          bound_at: params[5],
          updated_at: params[6],
          last_joined_at: null,
          revoked_at: null,
          offline_tag: params[7] ?? null,
        });
        return [];
      }
      if (q.includes("FROM join_codes WHERE entitlement_id = ? AND status IN ('active', 'reserved', 'committed')")) {
        return Array.from(codes.values())
          .filter((r) => r.entitlement_id === params[0] && (r.status === "active" || r.status === "reserved" || r.status === "committed"))
          .map((r) => ({ ...r }));
      }
      if (q.includes("FROM join_codes WHERE entitlement_id = ? AND status IN")) {
        return Array.from(codes.values())
          .filter((r) => r.entitlement_id === params[0] && (r.status === "active" || r.status === "reserved"))
          .map((r) => ({ ...r }));
      }
      if (q.includes("FROM join_codes WHERE code = ?")) {
        const row = codes.get(params[0]);
        return row ? [{ ...row }] : [];
      }
      if (q.startsWith("INSERT INTO join_codes")) {
        codes.set(params[0], {
          code: params[0],
          entitlement_id: params[1],
          token_hash: params[2],
          qq_number: params[3],
          nick: params[4],
          tier: params[5],
          status: "active",
          reservation_id: null,
          reserved_at: null,
          created_at: params[6],
          expires_at: params[7],
          committed_at: null,
        });
        return [];
      }
      if (q === "UPDATE join_codes SET status = 'superseded' WHERE code = ?") {
        const row = codes.get(params[0]);
        if (row) row.status = "superseded";
        return [];
      }
      if (q === "UPDATE join_codes SET status = 'expired' WHERE code = ?") {
        const row = codes.get(params[0]);
        if (row) row.status = "expired";
        return [];
      }
      if (q === "UPDATE join_codes SET status = 'expired', reservation_id = NULL WHERE code = ?") {
        const row = codes.get(params[0]);
        if (row) { row.status = "expired"; row.reservation_id = null; }
        return [];
      }
      if (q === "UPDATE join_codes SET status = 'revoked', reservation_id = NULL WHERE code = ?") {
        const row = codes.get(params[0]);
        if (row) { row.status = "revoked"; row.reservation_id = null; }
        return [];
      }
      if (q.startsWith("UPDATE join_codes SET status = 'reserved'")) {
        const row = codes.get(params[2]);
        if (row) { row.status = "reserved"; row.reservation_id = params[0]; row.reserved_at = params[1]; }
        return [];
      }
      if (q.startsWith("UPDATE join_codes SET status = 'committed'")) {
        const row = codes.get(params[1]);
        if (row) { row.status = "committed"; row.committed_at = params[0]; }
        return [];
      }
      if (q.startsWith("UPDATE join_codes SET status = ?, reservation_id = NULL, reserved_at = NULL")) {
        const row = codes.get(params[1]);
        if (row) { row.status = params[0]; row.reservation_id = null; row.reserved_at = null; }
        return [];
      }
      throw new Error(`Unsupported mock SQL: ${q}`);
    },
  };

  return {
    async issueJoinCode(args) { return runQqVipOp(execSqlCompat, "issue", args, { nowMs: now(), rngBytes }); },
    async reserveJoinCode(args) { return runQqVipOp(execSqlCompat, "reserve", args, { nowMs: now(), rngBytes }); },
    async commitJoinCode(args) { return runQqVipOp(execSqlCompat, "commit", args, { nowMs: now(), rngBytes }); },
    async releaseJoinCode(args) { return runQqVipOp(execSqlCompat, "release", args, { nowMs: now(), rngBytes }); },
    async getMemberStatus(args) { return runQqVipOp(execSqlCompat, "member_status", args, { nowMs: now(), rngBytes }); },
    async offline2faSync(args) { return runQqVipOp(execSqlCompat, "offline_2fa_sync", args, { nowMs: now(), rngBytes }); },
    async adminLookup(args) { return runQqVipOp(execSqlCompat, "admin_lookup", args, { nowMs: now(), rngBytes }); },
    async adminRebind(args) { return runQqVipOp(execSqlCompat, "admin_rebind", args, { nowMs: now(), rngBytes }); },
    async adminRevoke(args) { return runQqVipOp(execSqlCompat, "admin_revoke", args, { nowMs: now(), rngBytes }); },
    _debug: { bindings, codes, syncEvents, audit },
  };
}
