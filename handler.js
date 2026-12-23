import {
  DEFAULT_QQ_VIP_CODE_TTL_SECONDS,
  QQ_JOIN_CODE_RE,
  QQ_NUMBER_RE,
  resolveEntitlementId,
} from "./qq_vip_logic.js";

const DEFAULT_REPO = "wushuai0802/myfinder-device-battery";
const DEFAULT_IMAGE_ORIGIN = "https://myfinder-feedback-relay.wushuai591459380.workers.dev";
const MAX_BODY_BYTES = 32768;
const MAX_IMAGE_BODY_BYTES = 2621440;
const MAX_IMAGES = 3;
const MIN_IMAGE_BYTES = 16;
const MAX_IMAGE_BYTES = 524288;
const MAX_IMAGE_BASE64_CHARS = Math.ceil(MAX_IMAGE_BYTES / 3) * 4;
const IMAGE_ROUTE_PREFIX = "/images/v1/";
const IMAGE_KEY_PREFIX = "img/v1/";
const IMAGE_QUOTA_KEY_PREFIX = "meta/quota/";
const IMAGE_QUOTA_CAS_RETRIES = 4;
const DEFAULT_MONTHLY_IMAGE_COUNT_LIMIT = 1500;
const DEFAULT_MONTHLY_IMAGE_BYTES_LIMIT = 500 * 1024 * 1024;
const DEFAULT_IMAGE_ORIGIN_READS_PER_MIN = 60;
const DEFAULT_IMAGE_ORIGIN_READS_PER_DAY = 2000;
const IMAGE_CACHE_CONTROL = "public, max-age=2592000, immutable";
const IMAGE_NOT_FOUND_CACHE_CONTROL = "public, max-age=60";
const IMAGE_MEM_CACHE_MAX_ENTRIES = 16;
const IMAGE_MEM_CACHE_MAX_ITEM_BYTES = 256 * 1024;
const IMAGE_MEM_CACHE_MAX_TOTAL_BYTES = 4 * 1024 * 1024;
const IMAGE_MEM_CACHE_TTL = 10 * 60 * 1000;
const IMAGE_MEM_404_MAX_ENTRIES = 256;
const IMAGE_MEM_404_TTL = 60 * 1000;
const IMAGE_PATH_PATTERN = /^([0-9]{4}-(?:0[1-9]|1[0-2]))\/([0-9a-f]{32})\.(png|jpg|webp)$/;
const IMAGE_TYPES = Object.freeze({
  "image/png": "png",
  "image/jpeg": "jpg",
  "image/webp": "webp",
});
const EXT_TO_MIME = Object.freeze({
  png: "image/png",
  jpg: "image/jpeg",
  webp: "image/webp",
});
const HOUR = 60 * 60 * 1000;
const DAY = 24 * HOUR;
const MAX_ADDRESSES = 10000;
const GITHUB_TIMEOUT = 10000;
const MINUTE = 60 * 1000;
const DEVICE_PACK_PREFIX = "/device-pack/v1/";
const DEVICE_PACK_UPSTREAM = "https://github.com/wushuai0802/myfinder-device-battery/releases/download/device-pack/";
const DEVICE_PACK_HOSTS = new Set([
  "github.com", "objects.githubusercontent.com", "release-assets.githubusercontent.com",
]);
const DEVICE_PACK_NAME = /^device-pack-v1-(latest|[1-9][0-9]{0,9})\.json(\.sig)?$/;
const MAX_DEVICE_PACK_FILES = 64;
const UPDATE_MANIFEST_PREFIX = "/update/v2/";
const UPDATE_MANIFEST_KEY_PREFIX = "update/v2/";
const UPDATE_MANIFEST_CACHE_CONTROL = "public, max-age=120";
const UPDATE_MANIFEST_NOT_FOUND_CACHE_CONTROL = "public, max-age=30";
const UPDATE_MANIFEST_MEM_TTL = 60 * 1000;
const UPDATE_MANIFEST_404_TTL = 30 * 1000;
const UPDATE_MANIFEST_FILES = Object.freeze({
  "latest.json": Object.freeze({ contentType: "application/json; charset=utf-8", maxBytes: 262144 }),
  "latest.json.sig": Object.freeze({ contentType: "application/octet-stream", maxBytes: 16384 }),
  "latest.signed.json": Object.freeze({ contentType: "application/json; charset=utf-8", maxBytes: 393216 }),
});
const UPDATE_SIGNED_BUNDLE_NAME = "latest.signed.json";
const SPONSOR_UPDATE_PREFIX = "/update/v2/sponsor/";
const SPONSOR_PACKAGE_KEY_PREFIX = "update/v2/packages/";
const SUPPORTER_ACTIVATE_PATH = "/supporter/v1/activate";
const SUPPORTER_DEACTIVATE_PATH = "/supporter/v1/deactivate";
const SUPPORTER_QQ_JOIN_CODE_PATH = "/supporter/v1/qq-join-code";
const SUPPORTER_QQ_BOT_RESERVE_PATH = "/supporter/v1/qq-bot/reserve";
const SUPPORTER_QQ_BOT_COMMIT_PATH = "/supporter/v1/qq-bot/commit";
const SUPPORTER_QQ_BOT_RELEASE_PATH = "/supporter/v1/qq-bot/release";
const SUPPORTER_QQ_BOT_MEMBER_STATUS_PATH = "/supporter/v1/qq-bot/member-status";
const SUPPORTER_QQ_BOT_OFFLINE_2FA_SYNC_PATH = "/supporter/v1/qq-bot/offline-2fa-sync";
const SUPPORTER_QQ_BOT_ADMIN_LOOKUP_PATH = "/supporter/v1/qq-bot/admin/lookup";
const SUPPORTER_QQ_BOT_ADMIN_REBIND_PATH = "/supporter/v1/qq-bot/admin/rebind";
const SUPPORTER_QQ_BOT_ADMIN_REVOKED_PATH = "/supporter/v1/qq-bot/admin/revoke";
const SUPPORTER_CLAIM_VAULT_PUT_PATH = "/supporter/v1/claim-vault/put";
const SUPPORTER_CLAIM_VAULT_FETCH_PATH = "/supporter/v1/claim-vault/fetch";
const SUPPORTER_CLAIM_VAULT_KEY_PREFIX = "meta/supporter-claim-vault/v1/";
const SUPPORTER_CLAIM_INTAKE_PREFIX = "/supporter/v1/claim-intake/";
const SUPPORTER_CLAIM_INTAKE_KEY_PREFIX = "meta/supporter-claim-intake/v1/";
const PRIVATE_CLAIM_MARKER_PREFIX = "<!-- myfinder-claim-private:v1";
const PRIVATE_SUPPLEMENT_MARKER_PREFIX = "<!-- myfinder-claim-private-supplement:v1";
const SUPPORTER_CLAIM_INTAKE_GET_RE = /^\/supporter\/v1\/claim-intake\/([1-9]\d{0,9})$/;
const SUPPORTER_CLAIM_INTAKE_IMG_RE = /^\/supporter\/v1\/claim-intake\/([1-9]\d{0,9})\/image\/([0-9a-f]{32}\.(?:png|jpg|webp))$/;
const SUPPORTER_ADMIN_IMAGE_PURGE_PATH = "/supporter/v1/admin/image-purge";
const DEFAULT_CLAIM_VAULT_FETCH_IP_HOUR_LIMIT = 20;
const SUPPORTER_TOKEN_LEAK_RE = /MF-SUP1\.[A-Za-z0-9_-]{6,}(?:\.[A-Za-z0-9_-]{6,})?/gi;
const QQ_JOIN_CODE_LEAK_RE = /MFQQ-[A-Z2-9]{6,}/gi;
const OFFLINE_2FA_LEAK_RE = /MF2F-[SCF][0-9A-F]{10}-[A-Z2-7]{8}/gi;
const CLAIM_CODE_RE = /\bMF-\d{4}\b/i;
const DEFAULT_QQ_VIP_GROUP_ID = "1141321904";
const DEFAULT_QQ_VIP_GROUP_NAME = "my finder VIP";
const DEFAULT_QQ_VIP_ISSUE_IP_HOUR_LIMIT = 20;
const DEFAULT_QQ_VIP_ISSUE_TOKEN_HOUR_LIMIT = 10;
const SUPPORTER_BINDING_KEY_PREFIX = "meta/supporter-bindings/v1/";
const SUPPORTER_REVOKED_KEY_PREFIX = "meta/supporter-revoked/v1/";
const DYNAMIC_REVOKED_CACHE_TTL_MS = 30 * 1000;
const DYNAMIC_REVOKED_CACHE_MAX_ENTRIES = 512;
const SUPPORTER_BINDING_CAS_RETRIES = 5;
const SUPPORTER_LEASE_PREFIX = "MF-LEASE1.";
const SUPPORTER_LEASE_KEY_ID = "lease-2026";
const SUPPORTER_ACTIVATION_MAX_BODY_BYTES = 4096;
const DEFAULT_SUPPORTER_UNBIND_COOLDOWN_DAYS = 90;
const DEFAULT_SUPPORTER_ACTIVATE_IP_HOUR_LIMIT = 30;
const DEFAULT_SUPPORTER_ACTIVATE_TOKEN_HOUR_LIMIT = 20;
const DEFAULT_SUPPORTER_DEACTIVATE_IP_HOUR_LIMIT = 20;
const DEFAULT_SUPPORTER_DEACTIVATE_TOKEN_HOUR_LIMIT = 10;
const DEVICE_ID_RE = /^[0-9a-f]{64}$/;
const SPONSOR_TOKEN_PREFIX = "MF-SUP1.";
const SPONSOR_APP_ID = "myfinder-device-battery";
const SPONSOR_ELIGIBLE_TIERS = new Set(["coffee", "founder"]);
const SPONSOR_MAX_TOKEN_LENGTH = 2048;
const SPONSOR_MAX_PAYLOAD_BYTES = 1024;
const SPONSOR_MAX_SIG_BYTES = 1024;
const SPONSOR_MAX_PACKAGE_BYTES = 100 * 1024 * 1024;
const SPONSOR_MAX_SUMS_BYTES = 262144;
const SPONSOR_MAX_SUMS_SIG_BYTES = 16384;
const DEFAULT_SPONSOR_COFFEE_HOUR_LIMIT = 60;
const DEFAULT_SPONSOR_FOUNDER_HOUR_LIMIT = 120;
const DEFAULT_SPONSOR_ADDRESS_HOUR_LIMIT = 150;
const SPONSOR_VARY_HEADER = "X-MyFinder-Supporter, X-MyFinder-Device";
const SPONSOR_VERSION_RE = /^(0|[1-9][0-9]*)\.(0|[1-9][0-9]*)\.(0|[1-9][0-9]*)(?:-beta\.(0|[1-9][0-9]*))?$/;
const DEFAULT_SUPPORTER_PUBLIC_JWK = Object.freeze({
  kty: "RSA",
  n: "5Rp-cdwPDCkEarIn8skfCaDyZ_wpPWKgeWyLNTDWrd3kkpOW9rcsLWrvyYObwQ8NNfnsGlqMYsc6BzOb6ZnUxTkDbwZAn-6QB9MEh8PrkG9PL4ZbcSco4dmr2hi9D5EurnIHpDCQd-75u4yMiMd93VprToE7w_sSOXXmHk602ny5TXtLdNTIWSRMT9RAZ5hxwFnRekflG1fmrxXyuO72gzRy7XVvNrHRa_TwrDVGMxg1djpYs7OFtZXTX6dszekah5OSg9d4or1fUK8ll71xBFTswiD4JQ_3tQ3y66MIjoKJM9KQp41Q4-WiXgKCnWe1vpZiM_IJlMB2agdjSmYfQoxBiWuL2dc0PAJrAeyuLBq348NnBw3ik7J7h9MbFMHsHG5oFyAZR10X-GPzsSAvLSiPvaNn3bnYE9NhKm6FMGJjRS1ecsQ-YUhRBatMjSwRDtbkGFmnadynp0GV5r2lyjZXeaF7PeLAXotPwUrXMriIj-1W4BhPVoe4X9M-BKqZ",
  e: "AQAB",
  alg: "RS256",
  ext: false,
});
const DEFAULT_SUPPORTER_SUB_PUBLIC_JWKS = Object.freeze({
  "supporter-2026": Object.freeze({
    kty: "RSA",
    n: "2S3HRrjaB72S_MIa-nmXtn5c9DsaIQy488hjA6j93cgD1IOQ9hoRsnHgCe5K3xzxhyfgSlgkUGk82yuv-sYw_i4jFbv_HC8Nicw5DhMRRIZTk6Rhw-fSdS4N9O-kfNRANCHw5fW1LCxik1S1cJHyxmL65Z-ANJ_vAUStDTxHygleIqTSZ8l_2me8WT-ICa7n-56jUjTt4ucjYD7hXJdGN8pIVoXSqIIyeLgc3hMqZhbd6UA1KDBBKt-ELKyvZzrJR-Ma6-DpZ9iWaxadI6dl0jacRlA5odvI3mP-Ox0Yi0LazJrpimpMLG3lOZXTRGBes1Nl9C2Y5AqKJ8VeGSdstQ",
    e: "AQAB",
    alg: "RS256",
    ext: false,
  }),
});
const CATEGORIES = Object.freeze({
  device: "设备不识别",
  battery: "电量或 DPI 不对",
  ui: "界面或操作",
  other: "其他",
});
const FIELDS = ["schema", "category", "description", "diagnostics", "appVersion"];
const SUPPLEMENT_FIELDS = ["schema", "number", "replyKey", "requestId", "description", "diagnostics", "appVersion"];
const SUPPLEMENT_PREFIX = "<!-- myfinder-supplement:v1 ";
const TRIAGE_MARKER = "<!-- myfinder-triage:v1 -->";
const CANONICAL_LINE_RE = /^<!--\s*myfinder-canonical:\s*([1-9][0-9]{0,8})\s*-->$/;
const REPLY_NOTICE = "<!-- 程序内反馈凭证摘要，请勿删除下一行 -->";
const REPLY_TTL = 10 * MINUTE;

class RelayError extends Error {
  constructor(stage, status, kind) {
    super();
    this.stage = stage;
    this.status = status;
    this.kind = kind;
  }
}

function json(status, body, headers = {}) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json; charset=utf-8", ...headers },
  });
}

function error(status, code, headers) {
  return json(status, { error: code }, headers);
}

function limited(seconds) {
  return error(429, "rate_limited", { "Retry-After": String(seconds) });
}

function cleanText(text) {
  return text.replace(/\r\n/g, "\n").replace(/[\u0000-\u0008\u000b-\u001f\u007f-\u009f]/g, "");
}

function redactSecrets(text) {
  if (typeof text !== "string" || !text) return "";
  return text
    .replace(SUPPORTER_TOKEN_LEAK_RE, "[已自动脱敏:MF-SUP1]")
    .replace(QQ_JOIN_CODE_LEAK_RE, "[已自动脱敏:MFQQ]")
    .replace(OFFLINE_2FA_LEAK_RE, "[已自动脱敏:MF2F]");
}

function isSupporterClaimDescription(text) {
  if (typeof text !== "string" || !text) return false;
  if (/^\s*\[赞赏(?:感谢码|升档)登记\]/m.test(text)) return true;
  if ((text.includes("赞赏感谢码登记") || text.includes("赞赏升档登记")) && CLAIM_CODE_RE.test(text)) return true;
  if (text.includes("付款微信名：") && text.includes("赞赏金额：")) return true;
  return false;
}

function isSupporterUpgradeDescription(text) {
  if (typeof text !== "string" || !text) return false;
  return /^\s*\[赞赏升档登记\]/m.test(text) || text.includes("赞赏升档登记");
}

function extractClaimCode(text) {
  if (typeof text !== "string" || !text) return "";
  const match = CLAIM_CODE_RE.exec(text);
  return match ? match[0].toUpperCase() : "";
}

function isPrivateClaimIssue(issue) {
  if (!issue || typeof issue !== "object") return false;
  const body = typeof issue.body === "string" ? issue.body : "";
  const title = typeof issue.title === "string" ? issue.title : "";
  return body.includes(PRIVATE_CLAIM_MARKER_PREFIX)
    || title.includes("[赞赏感谢码登记]")
    || title.includes("[赞赏升档登记]");
}

function characters(text) {
  return Array.from(text);
}

function matchesImageMagic(mime, bytes) {
  if (mime === "image/png") {
    return bytes.byteLength >= 24
      && bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47
      && bytes[4] === 0x0d && bytes[5] === 0x0a && bytes[6] === 0x1a && bytes[7] === 0x0a
      && bytes[12] === 0x49 && bytes[13] === 0x48 && bytes[14] === 0x44 && bytes[15] === 0x52;
  }
  if (mime === "image/jpeg") {
    return bytes.byteLength >= 16
      && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff && bytes[3] >= 0xc0
      && bytes[bytes.byteLength - 2] === 0xff && bytes[bytes.byteLength - 1] === 0xd9;
  }
  if (mime === "image/webp") {
    return bytes.byteLength >= 12
      && bytes[0] === 0x52 && bytes[1] === 0x49 && bytes[2] === 0x46 && bytes[3] === 0x46
      && bytes[8] === 0x57 && bytes[9] === 0x45 && bytes[10] === 0x42 && bytes[11] === 0x50;
  }
  return false;
}

function decodeImages(rawImages) {
  if (!Array.isArray(rawImages) || rawImages.length < 1 || rawImages.length > MAX_IMAGES) return null;
  const decoded = [];
  for (const item of rawImages) {
    if (!item || typeof item !== "object" || Array.isArray(item)) return null;
    const keys = Object.keys(item);
    if (keys.length !== 2 || !Object.hasOwn(item, "mime") || !Object.hasOwn(item, "data")) return null;
    if (typeof item.mime !== "string" || !Object.hasOwn(IMAGE_TYPES, item.mime)) return null;
    if (typeof item.data !== "string" || item.data.length < 24 || item.data.length > MAX_IMAGE_BASE64_CHARS
        || item.data.length % 4 !== 0 || !/^[A-Za-z0-9+/]+={0,2}$/.test(item.data)) {
      return null;
    }
    let binary;
    try { binary = atob(item.data); } catch { return null; }
    if (binary.length < MIN_IMAGE_BYTES || binary.length > MAX_IMAGE_BYTES) return null;
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
    if (!matchesImageMagic(item.mime, bytes)) return null;
    decoded.push({ mime: item.mime, ext: IMAGE_TYPES[item.mime], bytes });
  }
  return decoded;
}

function imageMarkdown(urls) {
  const lines = urls.map((url, index) => `![反馈图片 ${index + 1}](${url})`);
  return `### 附带图片\n\n${lines.join("\n\n")}`;
}

async function readPayload(request, route = "/feedback") {
  const withImages = route === "/feedback/with-images" || route === "/feedback/supplement/with-images";
  const limit = route === "/feedback/replies" ? 2048 : withImages ? MAX_IMAGE_BODY_BYTES : MAX_BODY_BYTES;
  const length = request.headers.get("content-length");
  if (length !== null) {
    if (!/^\d+$/.test(length)) return { failure: error(400, "invalid") };
    if (Number(length) > limit) return { failure: error(413, "too_large") };
  }
  const type = request.headers.get("content-type")?.split(";", 1)[0].trim().toLowerCase();
  if (type !== "application/json" || !request.body) {
    return { failure: error(400, "invalid") };
  }

  const reader = request.body.getReader();
  const chunks = [];
  let size = 0;
  let payload;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > limit) {
        // Do not wait for an untrusted stream's cancellation callback.
        void reader.cancel().catch(() => {});
        return { failure: error(413, "too_large") };
      }
      chunks.push(value);
    }
    const bytes = new Uint8Array(size);
    let offset = 0;
    for (const chunk of chunks) {
      bytes.set(chunk, offset);
      offset += chunk.byteLength;
    }
    payload = JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(bytes));
  } catch {
    return { failure: error(400, "invalid") };
  } finally {
    reader.releaseLock();
  }

  const supplement = route === "/feedback/supplement" || route === "/feedback/supplement/with-images";
  const replies = route === "/feedback/replies";
  const baseFields = replies ? ["schema", "numbers"] : supplement ? SUPPLEMENT_FIELDS
    : payload?.schema === 2 ? [...FIELDS, "replyKey"] : FIELDS;
  const fields = replies && payload && typeof payload === "object" && !Array.isArray(payload) && Object.hasOwn(payload, "fresh")
    ? [...baseFields, "fresh"]
    : withImages ? [...baseFields, "images"] : baseFields;
  if (!payload || typeof payload !== "object" || Array.isArray(payload)
      || Object.keys(payload).length !== fields.length
      || !fields.every((field) => Object.hasOwn(payload, field))) {
    return { failure: error(400, "invalid") };
  }
  if (replies) {
    if (payload.schema !== 1 || !Array.isArray(payload.numbers)
        || payload.numbers.length < 1 || payload.numbers.length > 10
        || !payload.numbers.every(positiveInteger)
        || new Set(payload.numbers).size !== payload.numbers.length
        || (Object.hasOwn(payload, "fresh") && typeof payload.fresh !== "boolean")) {
      return { failure: error(400, "invalid") };
    }
    return { payload };
  }
  if ((supplement ? payload.schema !== 1 : ![1, 2].includes(payload.schema))
      || (!supplement && (typeof payload.category !== "string" || !Object.hasOwn(CATEGORIES, payload.category)))
      || ((supplement || payload.schema === 2) && !validReplyKey(payload.replyKey))
      || (supplement && (!positiveInteger(payload.number) || typeof payload.requestId !== "string"
        || !/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/.test(payload.requestId)
        || payload.requestId.length !== 36))
      || typeof payload.description !== "string"
      || (payload.diagnostics !== null && typeof payload.diagnostics !== "string")
      || typeof payload.appVersion !== "string") {
    return { failure: error(400, "invalid") };
  }

  const description = payload.description.trim();
  const descriptionLength = characters(description).length;
  if (descriptionLength < 5 || descriptionLength > 2000
      || (payload.diagnostics !== null && characters(payload.diagnostics).length > 20000)
      || payload.appVersion.length > 32
      || /^\d+\.\d+\.\d+(-[0-9A-Za-z.]+)?$/.exec(payload.appVersion)?.[0] !== payload.appVersion) {
    return { failure: error(400, "invalid") };
  }
  let images = [];
  if (withImages) {
    images = decodeImages(payload.images);
    if (!images) return { failure: error(400, "invalid") };
  }
  return {
    payload: {
      ...payload,
      description: cleanText(description),
      diagnostics: payload.diagnostics === null ? null : cleanText(payload.diagnostics),
      images,
    },
  };
}

function positiveInteger(value) {
  return Number.isSafeInteger(value) && value > 0;
}

function validReplyKey(value) {
  if (typeof value !== "string" || value.length !== 43 || !/^[A-Za-z0-9_-]{43}$/.test(value)) return false;
  return atob(value.replace(/-/g, "+").replace(/_/g, "/") + "=").length === 32;
}

async function replyHash(key) {
  const digest = await globalThis.crypto.subtle.digest(
    "SHA-256", new TextEncoder().encode("myfinder/reply/v1\0" + key),
  );
  return Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, "0")).join("");
}

function replyMarker(body) {
  if (typeof body !== "string") return null;
  const lastLine = body.trimEnd().split("\n").at(-1);
  return /^<!-- myfinder-reply:v1 sha256=([0-9a-f]{64}) -->$/.exec(lastLine)?.[1] ?? null;
}

async function equalHash(left, right) {
  // Delegate constant-time tag comparison to Web Crypto, not a JS string comparison.
  // This fixed public HMAC key is only a comparison aid, not a stored secret.
  const crypto = globalThis.crypto.subtle;
  const key = await crypto.importKey("raw", new Uint8Array(32), { name: "HMAC", hash: "SHA-256" }, false, ["sign", "verify"]);
  const encoder = new TextEncoder();
  const signature = await crypto.sign("HMAC", key, encoder.encode(left));
  return crypto.verify("HMAC", key, signature, encoder.encode(right));
}

function supplementContent(payload, imageUrls = []) {
  const safeDesc = redactSecrets(payload.description);
  let body = `${SUPPLEMENT_PREFIX}request=${payload.requestId} -->\n来自程序内补充 · 版本 ${payload.appVersion}\n\n**描述**\n${codeBlock(safeDesc)}`;
  if (imageUrls.length) {
    body += `\n\n${imageMarkdown(imageUrls)}`;
  }
  if (payload.diagnostics !== null) {
    body += `\n\n<details><summary>诊断信息</summary>\n\n${codeBlock(redactSecrets(payload.diagnostics))}\n\n</details>`;
  }
  return { body };
}

function privateClaimSupplementContent(payload, imageCount = 0) {
  const imgNote = imageCount > 0 ? `与 ${imageCount} 张截图` : "";
  return {
    body: `${SUPPLEMENT_PREFIX}request=${payload.requestId} -->\n来自程序内补充 · 版本 ${payload.appVersion}\n\n${PRIVATE_SUPPLEMENT_MARKER_PREFIX} request=${payload.requestId} images=${imageCount} -->\n（赞赏补充资料${imgNote}已转存至私密核验区，不在公开页面展示。）`,
  };
}

// Timestamp reservations are retained for successful or uncertain writes, and removable
// for definite failures. Maps are keyed only by address hashes (or a fixed global key).
function slidingQuota(limit, window) {
  const entries = new Map();
  return (key, at) => {
    for (const [storedKey, events] of entries) {
      while (events.length && events[0].at <= at - window) events.shift();
      if (!events.length) entries.delete(storedKey);
    }
    let events = entries.get(key);
    if (!events) {
      if (entries.size >= MAX_ADDRESSES) return { retry: Math.ceil(window / 1000) };
      events = [];
      entries.set(key, events);
    }
    if (limit <= 0) return { retry: Math.ceil(window / 1000) };
    if (events.length >= limit) return { retry: Math.max(1, Math.ceil((events[0].at + window - at) / 1000)) };
    const event = { at };
    events.push(event);
    return { release() {
      const index = events.indexOf(event);
      if (index !== -1) events.splice(index, 1);
      if (!events.length && entries.get(key) === events) entries.delete(key);
    } };
  };
}

function codeBlock(text) {
  let longest = 0;
  for (const run of text.matchAll(/`+/g)) longest = Math.max(longest, run[0].length);
  const fence = "`".repeat(Math.max(3, longest + 1));
  return `${fence}\n${text}\n${fence}`;
}

function issueContent(payload, imageUrls = []) {
  const category = CATEGORIES[payload.category];
  const safeDesc = redactSecrets(payload.description);
  const firstLine = characters(safeDesc.split("\n", 1)[0]).slice(0, 40).join("");
  const title = redactSecrets(characters(`[程序内反馈] ${category}：${firstLine}`
    .replace(/[\r\n\u2028\u2029]/g, " ").replace(/@/g, "＠").replace(/#/g, "＃"))
    .slice(0, 120).join(""));
  let body = `来自程序内反馈 · 版本 ${payload.appVersion}\n\n**类型**：${category}\n\n**描述**\n${codeBlock(safeDesc)}`;
  if (imageUrls.length) {
    body += `\n\n${imageMarkdown(imageUrls)}`;
  }
  if (payload.diagnostics) {
    body += `\n\n<details><summary>诊断信息</summary>\n\n${codeBlock(redactSecrets(payload.diagnostics))}\n\n</details>`;
  }
  return { title, body, labels: ["in-app-feedback"] };
}

function privateClaimIssueContent(payload, claimCode, imageCount = 0, isUpgrade = false) {
  const safeClaim = claimCode || "待核验";
  const markerClaim = claimCode || "NONE";
  const tag = isUpgrade ? "赞赏升档登记" : "赞赏感谢码登记";
  const title = `[程序内反馈] 其他：[${tag}][${safeClaim}]`;
  const imgLine = imageCount > 0
    ? `\n\n**附带截图**：已私密转存 ${imageCount} 张（不在公开页面展示）`
    : "";
  const body = `来自程序内反馈 · 版本 ${payload.appVersion}\n\n**类型**：其他\n\n**登记暗号**：${safeClaim}\n\n> 为保护个人隐私，付款昵称、金额、时间与收款截图已转存至维护者私密核验区，不在公开页面展示。${imgLine}\n\n${PRIVATE_CLAIM_MARKER_PREFIX} claim=${markerClaim} -->`;
  return { title, body, labels: ["in-app-feedback"] };
}

async function hashAddress(info) {
  const address = typeof info === "string" ? info : info?.remoteAddr?.hostname;
  const input = typeof address === "string" && address ? `address:${address}` : "unknown";
  const digest = await globalThis.crypto.subtle.digest("SHA-256", new TextEncoder().encode(input));
  return Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, "0")).join("");
}

function devicePackResponse(response, method) {
  response.headers.set("X-Content-Type-Options", "nosniff");
  return method === "HEAD"
    ? new Response(null, { status: response.status, headers: response.headers }) : response;
}

function matchesETag(condition, etag) {
  if (condition?.trim() === "*") return true;
  if (!condition || !etag) return false;
  // GET/HEAD use weak comparison; quoted tags may themselves contain commas.
  return Array.from(condition.matchAll(/(?:W\/)?"[\x21\x23-\x7e\x80-\xff]*"/g))
    .some(([tag]) => tag.replace(/^W\//, "") === etag.replace(/^W\//, ""));
}

function createDevicePackMirror(fetchImpl, now) {
  const cache = new Map();
  const addresses = new Map();

  function reserve(key, at) {
    for (const [storedKey, times] of addresses) {
      while (times.length && times[0] <= at - MINUTE) times.shift();
      if (!times.length) addresses.delete(storedKey);
    }
    let times = addresses.get(key);
    if (!times) {
      if (addresses.size >= MAX_ADDRESSES) return 60;
      times = [];
      addresses.set(key, times);
    }
    if (times.length >= 60) return Math.max(1, Math.ceil((times[0] + MINUTE - at) / 1000));
    times.push(at);
    return 0;
  }

  async function download(filename, limit) {
    const controller = new AbortController();
    let timeout;
    let response;
    let reader;
    let status = 0;
    try {
      return await Promise.race([
        new Promise((_, reject) => {
          timeout = setTimeout(() => {
            reject(new RelayError("device_pack", status, "timeout"));
            controller.abort();
            if (reader) void reader.cancel().catch(() => {});
          }, GITHUB_TIMEOUT);
        }),
        (async () => {
          try {
            // Never use the authenticated feedback client or any incoming headers.
            response = await fetchImpl(DEVICE_PACK_UPSTREAM + filename, {
              method: "GET", redirect: "follow", credentials: "omit", signal: controller.signal,
            });
          } catch {
            throw new RelayError("device_pack", 0, "network");
          }
          if (controller.signal.aborted) {
            // A fetch implementation can settle after the deadline despite abort.
            if (response.body) void response.body.cancel().catch(() => {});
            throw new RelayError("device_pack", 0, "timeout");
          }
          status = response.status;
          let finalURL;
          try { finalURL = new URL(response.url); } catch { /* Fail closed below. */ }
          if (!finalURL || finalURL.protocol !== "https:" || !DEVICE_PACK_HOSTS.has(finalURL.host)) {
            throw new RelayError("device_pack", status, "redirect");
          }
          if (status === 404) return null;
          if (status !== 200) throw new RelayError("device_pack", status, "http");
          const length = response.headers.get("content-length");
          if (length !== null && Number(length) > limit) {
            throw new RelayError("device_pack", status, "too_large");
          }
          const chunks = [];
          let size = 0;
          try {
            reader = response.body?.getReader();
            while (reader) {
              const { done, value } = await reader.read();
              controller.signal.throwIfAborted();
              if (done) break;
              size += value.byteLength;
              if (size > limit) throw new RelayError("device_pack", status, "too_large");
              chunks.push(value);
            }
          } catch (failure) {
            throw failure instanceof RelayError ? failure : new RelayError("device_pack", status, "bad_body");
          }
          const bytes = new Uint8Array(size);
          let offset = 0;
          for (const chunk of chunks) {
            bytes.set(chunk, offset);
            offset += chunk.byteLength;
          }
          return { bytes, etag: response.headers.get("etag") };
        })(),
      ]);
    } finally {
      clearTimeout(timeout);
      // Never wait for an upstream cancellation callback to finish.
      if (reader) {
        void reader.cancel().catch(() => {});
        reader.releaseLock();
      } else if (response?.body) {
        void response.body.cancel().catch(() => {});
      }
    }
  }

  return async (request, info, filename) => {
    const match = DEVICE_PACK_NAME.exec(filename);
    if (!match || match[0] !== filename || (match[1] === "latest" && match[2])) {
      return error(404, "invalid");
    }
    if (request.method !== "GET" && request.method !== "HEAD") {
      return error(405, "invalid", { Allow: "GET, HEAD" });
    }
    const key = await hashAddress(info);
    const at = now();
    const retry = reserve(key, at);
    if (retry) return limited(retry);

    const latest = match[1] === "latest";
    const signature = Boolean(match[2]);
    const ttl = latest ? 5 * MINUTE : DAY;
    for (const [name, entry] of cache) {
      if (entry.expires <= at) cache.delete(name);
    }
    let entry = cache.get(filename);
    if (!entry) {
      const downloaded = await download(filename, latest || signature ? 4096 : 256 * 1024);
      if (!downloaded) return error(404, "invalid");
      entry = { ...downloaded, expires: now() + ttl };
      cache.delete(filename);
      cache.set(filename, entry);
      if (cache.size > MAX_DEVICE_PACK_FILES) cache.delete(cache.keys().next().value);
    }
    const headers = {
      "Content-Type": signature ? "text/plain" : "application/json",
      "Cache-Control": latest ? "public, max-age=300" : "public, max-age=86400, immutable",
      ...(entry.etag === null ? {} : { ETag: entry.etag }),
    };
    if (matchesETag(request.headers.get("if-none-match"), entry.etag)) {
      return new Response(null, { status: 304, headers });
    }
    return new Response(request.method === "HEAD" ? null : entry.bytes, { headers });
  };
}

function normalizeNonNegativeLimit(value, fallback) {
  if (value === undefined) return fallback;
  return Number.isSafeInteger(value) && value >= 0 ? value : 0;
}

async function readR2Json(object) {
  if (typeof object.text === "function") return JSON.parse(await object.text());
  if (object.body instanceof Uint8Array) {
    return JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(object.body));
  }
  if (typeof object.arrayBuffer === "function") {
    return JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(await object.arrayBuffer()));
  }
  if (object.body !== undefined && object.body !== null) {
    return await new Response(object.body).json();
  }
  throw new Error("unreadable");
}

function decodeBase64Url(segment, maxBytes) {
  if (typeof segment !== "string" || segment.length === 0 || segment.length > maxBytes * 2) return null;
  if (!/^[A-Za-z0-9_-]+$/.test(segment)) return null;
  const mod = segment.length % 4;
  if (mod === 1) return null;
  let padded = segment.replace(/-/g, "+").replace(/_/g, "/");
  if (mod === 2) padded += "==";
  else if (mod === 3) padded += "=";
  let binary;
  try {
    binary = atob(padded);
  } catch {
    return null;
  }
  if (binary.length === 0 || binary.length > maxBytes) return null;
  const canonical = btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
  if (canonical !== segment) return null;
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return bytes;
}

function encodeBase64Url(bytes) {
  let binary = "";
  for (let i = 0; i < bytes.byteLength; i++) binary += String.fromCharCode(bytes[i]);
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/g, "");
}

async function sha256Hex(text) {
  const digest = await globalThis.crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
  return Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, "0")).join("");
}

function parseSponsorPackagePath(rawRest) {
  if (typeof rawRest !== "string" || !rawRest || rawRest.includes("%") || rawRest.includes("\\") || rawRest.includes("..")) {
    return null;
  }
  const slash = rawRest.indexOf("/");
  if (slash <= 0 || slash === rawRest.length - 1 || rawRest.indexOf("/", slash + 1) !== -1) {
    return null;
  }
  const version = rawRest.slice(0, slash);
  const filename = rawRest.slice(slash + 1);
  if (!SPONSOR_VERSION_RE.test(version)) return null;
  const zipName = `myfinder-device-battery-v${version}-windows-x64.zip`;
  let spec = null;
  if (filename === zipName) {
    spec = { contentType: "application/zip", maxBytes: SPONSOR_MAX_PACKAGE_BYTES, attachment: true };
  } else if (filename === "SHA256SUMS.txt") {
    spec = { contentType: "text/plain; charset=utf-8", maxBytes: SPONSOR_MAX_SUMS_BYTES, attachment: false };
  } else if (filename === "SHA256SUMS.txt.sig") {
    spec = { contentType: "application/octet-stream", maxBytes: SPONSOR_MAX_SUMS_SIG_BYTES, attachment: false };
  }
  if (!spec) return null;
  return {
    version,
    filename,
    r2Key: `${SPONSOR_PACKAGE_KEY_PREFIX}${version}/${filename}`,
    ...spec,
  };
}

function parseRevokedHashes(raw) {
  const fullSet = new Set();
  const prefixSet = new Set();
  const items = Array.isArray(raw) || raw instanceof Set
    ? Array.from(raw)
    : typeof raw === "string"
      ? raw.split(/[\s,;]+/)
      : [];
  for (const item of items) {
    if (typeof item !== "string") continue;
    const clean = item.trim().toLowerCase();
    if (!/^[0-9a-f]{12,64}$/.test(clean)) continue;
    if (clean.length === 64) fullSet.add(clean);
    else prefixSet.add(clean);
  }
  return { fullSet, prefixSet };
}

function isRevokedTokenHash(tokenHash, revoked) {
  if (!revoked || typeof tokenHash !== "string") return false;
  if (revoked.fullSet.has(tokenHash)) return true;
  for (const prefix of revoked.prefixSet) {
    if (tokenHash.startsWith(prefix)) return true;
  }
  return false;
}

async function verifySupporterHeader(rawHeader, getCryptoKey, revoked, options = {}) {
  const requireDirectTier = options.requireDirectTier !== false;
  if (typeof rawHeader !== "string" || !rawHeader.trim()) {
    return { ok: false, status: 401, code: "unauthorized" };
  }
  const trimmed = rawHeader.replace(/\s+/g, "");
  if (trimmed.length > SPONSOR_MAX_TOKEN_LENGTH || !trimmed.startsWith(SPONSOR_TOKEN_PREFIX)) {
    return { ok: false, status: 401, code: "invalid_token" };
  }
  const rest = trimmed.slice(SPONSOR_TOKEN_PREFIX.length);
  const dot = rest.indexOf(".");
  if (dot <= 0 || dot === rest.length - 1 || rest.indexOf(".", dot + 1) !== -1) {
    return { ok: false, status: 401, code: "invalid_token" };
  }
  const payloadBytes = decodeBase64Url(rest.slice(0, dot), SPONSOR_MAX_PAYLOAD_BYTES);
  const sigBytes = decodeBase64Url(rest.slice(dot + 1), SPONSOR_MAX_SIG_BYTES);
  if (!payloadBytes || !sigBytes) {
    return { ok: false, status: 401, code: "invalid_token" };
  }
  if (payloadBytes.length >= 3 && payloadBytes[0] === 0xef && payloadBytes[1] === 0xbb && payloadBytes[2] === 0xbf) {
    return { ok: false, status: 401, code: "invalid_token" };
  }
  let rawText;
  try {
    rawText = new TextDecoder("utf-8", { fatal: true }).decode(payloadBytes);
  } catch {
    return { ok: false, status: 401, code: "invalid_token" };
  }
  let payload;
  try {
    payload = JSON.parse(rawText);
  } catch {
    return { ok: false, status: 401, code: "invalid_token" };
  }
  if (!payload || typeof payload !== "object" || Array.isArray(payload)) {
    return { ok: false, status: 401, code: "invalid_token" };
  }
  if (payload.v !== 1 || payload.app !== SPONSOR_APP_ID) {
    return { ok: false, status: 401, code: "invalid_token" };
  }
  const rawKeyId = payload.key_id;
  if (rawKeyId !== undefined && rawKeyId !== null && typeof rawKeyId !== "string") {
    return { ok: false, status: 401, code: "invalid_token" };
  }
  const keyId = rawKeyId && rawKeyId.trim() ? rawKeyId.trim().toLowerCase() : "primary";
  let maxDevices = 0;
  if (payload.max_dev !== undefined && payload.max_dev !== null) {
    if (!Number.isSafeInteger(payload.max_dev) || payload.max_dev < 1 || payload.max_dev > 20) {
      return { ok: false, status: 401, code: "invalid_token" };
    }
    maxDevices = payload.max_dev;
  }
  const tokenId = typeof payload.jti === "string"
    ? payload.jti.replace(/[\u0000-\u001f\u007f-\u009f]/g, "").trim().slice(0, 64)
    : "";
  const nick = typeof payload.nick === "string"
    ? payload.nick.replace(/[\u0000-\u001f\u007f-\u009f\u200e\u200f\u061c\u202a-\u202e\u2066-\u2069]/g, "").trim()
    : "";
  if (!nick || nick.length > 64) {
    return { ok: false, status: 401, code: "invalid_token" };
  }

  let cryptoKey;
  try {
    cryptoKey = await getCryptoKey(keyId);
  } catch {
    throw new RelayError("sponsor_package", 0, "config");
  }
  if (!cryptoKey) {
    return { ok: false, status: 401, code: "invalid_token" };
  }
  let verified = false;
  try {
    verified = await globalThis.crypto.subtle.verify("RSASSA-PKCS1-v1_5", cryptoKey, sigBytes, payloadBytes);
  } catch {
    verified = false;
  }
  if (!verified) {
    return { ok: false, status: 401, code: "invalid_token" };
  }

  const tokenHash = await sha256Hex(trimmed);
  if (isRevokedTokenHash(tokenHash, revoked)) {
    return { ok: false, status: 403, code: "revoked" };
  }
  const tier = typeof payload.tier === "string" && payload.tier.trim()
    ? payload.tier.trim().toLowerCase()
    : "supporter";
  if (requireDirectTier && !SPONSOR_ELIGIBLE_TIERS.has(tier)) {
    return { ok: false, status: 403, code: "tier_required" };
  }
  return { ok: true, tier, nick, tokenHash, maxDevices, tokenId, keyId };
}

/**
 * Portable Fetch handler. info may be a hostname string or Deno's serve info.
 * Missing addresses share one bucket; forwarded headers are never trusted.
 */
export function createHandler({
  token,
  repo = DEFAULT_REPO,
  fetch: fetchImpl = globalThis.fetch,
  now = Date.now,
  disabled = false,
  log = console.error,
  maintainerId = 50058348,
  triageBotId = 41898282,
  replyReadBudget = 1200,
  addressCreateLimit = 3,
  globalHourLimit = 20,
  globalDayLimit = 200,
  replyReadAddressLimit = 30,
  imageUploadAddressLimit = 6,
  feishuWebhookSecret = null,
  imageStore = null,
  imageBaseUrl = null,
  imagesDisabled = false,
  imageCache = null,
  updateStore = null,
  updateCache = null,
  monthlyImageCountLimit = DEFAULT_MONTHLY_IMAGE_COUNT_LIMIT,
  monthlyImageBytesLimit = DEFAULT_MONTHLY_IMAGE_BYTES_LIMIT,
  imageOriginReadsPerMin = DEFAULT_IMAGE_ORIGIN_READS_PER_MIN,
  imageOriginReadsPerDay = DEFAULT_IMAGE_ORIGIN_READS_PER_DAY,
  supporterPublicJwk = DEFAULT_SUPPORTER_PUBLIC_JWK,
  supporterSubPublicJwks = DEFAULT_SUPPORTER_SUB_PUBLIC_JWKS,
  supporterLeasePrivateJwk = null,
  supporterUnbindCooldownDays = DEFAULT_SUPPORTER_UNBIND_COOLDOWN_DAYS,
  supporterRevokedHashes = "",
  sponsorCoffeeHourLimit = DEFAULT_SPONSOR_COFFEE_HOUR_LIMIT,
  sponsorFounderHourLimit = DEFAULT_SPONSOR_FOUNDER_HOUR_LIMIT,
  sponsorAddressHourLimit = DEFAULT_SPONSOR_ADDRESS_HOUR_LIMIT,
  qqVipStore = null,
  qqBotVerifySecret = null,
  qqBotWebhookUrl = "",
  qqBotWebhookSecret = "",
  vip2faMasterKey = "",
  qqVipGroupId = DEFAULT_QQ_VIP_GROUP_ID,
  qqVipGroupName = DEFAULT_QQ_VIP_GROUP_NAME,
  qqVipCodeTtlSeconds = DEFAULT_QQ_VIP_CODE_TTL_SECONDS,
} = {}) {
  if (typeof token === "string") token = token.trim();
  if (typeof feishuWebhookSecret === "string") feishuWebhookSecret = feishuWebhookSecret.trim();
  if (typeof qqBotVerifySecret === "string") qqBotVerifySecret = qqBotVerifySecret.trim();
  const normalizedQqBotWebhookUrl = typeof qqBotWebhookUrl === "string" ? qqBotWebhookUrl.trim().replace(/\/+$/, "") : "";
  const normalizedQqBotWebhookSecret = typeof qqBotWebhookSecret === "string" ? qqBotWebhookSecret.trim() : "";
  const normalizedVip2faMasterKey = typeof vip2faMasterKey === "string" ? vip2faMasterKey.trim() : "";
  const BASE32_ALPHA = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";
  function base32Encode(bytes) {
    let bits = 0;
    let value = 0;
    let out = "";
    for (let i = 0; i < bytes.length; i++) {
      value = (value << 8) | bytes[i];
      bits += 8;
      while (bits >= 5) {
        out += BASE32_ALPHA[(value >>> (bits - 5)) & 31];
        bits -= 5;
      }
    }
    if (bits > 0) out += BASE32_ALPHA[(value << (5 - bits)) & 31];
    return out;
  }
  function offline2faTierPrefix(tier) {
    const t = String(tier || "").trim().toLowerCase();
    if (t === "founder") return "F";
    if (t === "coffee") return "C";
    return "S";
  }
  let vip2faHmacKeyPromise = null;
  function getVip2faHmacKey() {
    if (!normalizedVip2faMasterKey || normalizedVip2faMasterKey.length < 32) return Promise.resolve(null);
    if (!vip2faHmacKeyPromise) {
      vip2faHmacKeyPromise = globalThis.crypto.subtle.importKey(
        "raw",
        new TextEncoder().encode(normalizedVip2faMasterKey),
        { name: "HMAC", hash: "SHA-256" },
        false,
        ["sign"],
      ).catch(() => {
        vip2faHmacKeyPromise = null;
        return null;
      });
    }
    return vip2faHmacKeyPromise;
  }
  async function deriveOffline2fa(tokenHash, tier) {
    const hmacKey = await getVip2faHmacKey();
    if (!hmacKey || typeof tokenHash !== "string" || !/^[0-9a-f]{10,}$/i.test(tokenHash.trim())) return null;
    const tag = offline2faTierPrefix(tier) + tokenHash.trim().slice(0, 10).toUpperCase();
    const mac = new Uint8Array(await globalThis.crypto.subtle.sign(
      "HMAC",
      hmacKey,
      new TextEncoder().encode(`mf-qq-2fa:v1|${tag}`),
    ));
    return {
      tag,
      secret: base32Encode(mac.subarray(0, 20)),
      groupId: normalizedQqVipGroupId,
      groupName: normalizedQqVipGroupName,
    };
  }
  const normalizedQqVipGroupId = typeof qqVipGroupId === "string" && qqVipGroupId.trim()
    ? qqVipGroupId.trim() : DEFAULT_QQ_VIP_GROUP_ID;
  const normalizedQqVipGroupName = typeof qqVipGroupName === "string" && qqVipGroupName.trim()
    ? qqVipGroupName.trim() : DEFAULT_QQ_VIP_GROUP_NAME;
  const normalizedQqVipCodeTtlSeconds = Number.isSafeInteger(qqVipCodeTtlSeconds) && qqVipCodeTtlSeconds >= 60 && qqVipCodeTtlSeconds <= 86400
    ? qqVipCodeTtlSeconds : DEFAULT_QQ_VIP_CODE_TTL_SECONDS;
  const normalizedAddressCreateLimit = normalizeNonNegativeLimit(addressCreateLimit, 3);
  const normalizedGlobalHourLimit = normalizeNonNegativeLimit(globalHourLimit, 20);
  const normalizedGlobalDayLimit = normalizeNonNegativeLimit(globalDayLimit, 200);
  const normalizedReplyReadAddressLimit = normalizeNonNegativeLimit(replyReadAddressLimit, 30);
  const normalizedImageUploadAddressLimit = normalizeNonNegativeLimit(imageUploadAddressLimit, 6);
  const normalizedMonthlyImageCountLimit = normalizeNonNegativeLimit(monthlyImageCountLimit, DEFAULT_MONTHLY_IMAGE_COUNT_LIMIT);
  const normalizedMonthlyImageBytesLimit = normalizeNonNegativeLimit(monthlyImageBytesLimit, DEFAULT_MONTHLY_IMAGE_BYTES_LIMIT);
  const normalizedOriginReadsPerMin = normalizeNonNegativeLimit(imageOriginReadsPerMin, DEFAULT_IMAGE_ORIGIN_READS_PER_MIN);
  const normalizedOriginReadsPerDay = normalizeNonNegativeLimit(imageOriginReadsPerDay, DEFAULT_IMAGE_ORIGIN_READS_PER_DAY);
  const normalizedSponsorCoffeeLimit = normalizeNonNegativeLimit(sponsorCoffeeHourLimit, DEFAULT_SPONSOR_COFFEE_HOUR_LIMIT);
  const normalizedSponsorFounderLimit = normalizeNonNegativeLimit(sponsorFounderHourLimit, DEFAULT_SPONSOR_FOUNDER_HOUR_LIMIT);
  const normalizedSponsorAddressLimit = normalizeNonNegativeLimit(sponsorAddressHourLimit, DEFAULT_SPONSOR_ADDRESS_HOUR_LIMIT);
  const normalizedUnbindCooldownDays = normalizeNonNegativeLimit(supporterUnbindCooldownDays, DEFAULT_SUPPORTER_UNBIND_COOLDOWN_DAYS);
  const revokedHashes = parseRevokedHashes(supporterRevokedHashes);
  const dynamicRevokedCache = new Map();
  function setDynamicRevokedCache(tokenHash, revoked) {
    if (dynamicRevokedCache.has(tokenHash)) dynamicRevokedCache.delete(tokenHash);
    dynamicRevokedCache.set(tokenHash, { revoked: Boolean(revoked), expiresAt: now() + DYNAMIC_REVOKED_CACHE_TTL_MS });
    while (dynamicRevokedCache.size > DYNAMIC_REVOKED_CACHE_MAX_ENTRIES) {
      const oldestKey = dynamicRevokedCache.keys().next().value;
      if (oldestKey === undefined) break;
      dynamicRevokedCache.delete(oldestKey);
    }
  }
  async function isTokenDynamicallyRevoked(tokenHash) {
    if (!effectiveUpdateStore || typeof effectiveUpdateStore.get !== "function" || !/^[0-9a-f]{64}$/.test(tokenHash)) {
      return false;
    }
    const cached = dynamicRevokedCache.get(tokenHash);
    if (cached && cached.expiresAt > now()) return cached.revoked;
    let obj;
    try {
      obj = await effectiveUpdateStore.get(`${SUPPORTER_REVOKED_KEY_PREFIX}${tokenHash}.json`);
    } catch {
      throw new RelayError("supporter_revoked", 503, "storage");
    }
    const isRev = Boolean(obj);
    setDynamicRevokedCache(tokenHash, isRev);
    return isRev;
  }
  async function writeDynamicRevocation(tokenHash, meta = {}) {
    if (!effectiveUpdateStore || typeof effectiveUpdateStore.put !== "function" || !/^[0-9a-f]{64}$/.test(tokenHash)) {
      return false;
    }
    const doc = JSON.stringify({
      schema: 1,
      entitlementId: String(meta.entitlementId || "").slice(0, 80),
      offlineTag: String(meta.offlineTag || "").slice(0, 16),
      revokedAt: String(meta.revokedAt || new Date(now()).toISOString()).slice(0, 64),
      reason: String(meta.reason || "admin_revoke").slice(0, 64),
    });
    try {
      await effectiveUpdateStore.put(`${SUPPORTER_REVOKED_KEY_PREFIX}${tokenHash}.json`, new TextEncoder().encode(doc), {
        httpMetadata: { contentType: "application/json; charset=utf-8", cacheControl: "no-store" },
      });
    } catch {
      throw new RelayError("supporter_revoked_put", 503, "storage");
    }
    setDynamicRevokedCache(tokenHash, true);
    return true;
  }
  async function verifySupporterToken(rawHeader, options = {}) {
    const auth = await verifySupporterHeader(rawHeader, getSupporterKey, revokedHashes, options);
    if (!auth.ok) return auth;
    if (await isTokenDynamicallyRevoked(auth.tokenHash)) {
      return { ok: false, status: 403, code: "revoked" };
    }
    return auth;
  }
  const supporterKeyPromises = new Map();
  function getSupporterKey(keyId = "primary") {
    const norm = typeof keyId === "string" && keyId.trim() ? keyId.trim().toLowerCase() : "primary";
    const jwk = norm === "primary"
      ? supporterPublicJwk
      : (supporterSubPublicJwks && Object.hasOwn(supporterSubPublicJwks, norm) ? supporterSubPublicJwks[norm] : null);
    if (!jwk) return Promise.resolve(null);
    if (!supporterKeyPromises.has(norm)) {
      const p = globalThis.crypto.subtle.importKey(
        "jwk",
        jwk,
        { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" },
        false,
        ["verify"],
      ).catch((err) => {
        supporterKeyPromises.delete(norm);
        throw err;
      });
      supporterKeyPromises.set(norm, p);
    }
    return supporterKeyPromises.get(norm);
  }
  let supporterLeaseKeyPromise = null;
  function getSupporterLeaseKey() {
    if (!supporterLeasePrivateJwk) return Promise.resolve(null);
    if (!supporterLeaseKeyPromise) {
      supporterLeaseKeyPromise = (async () => {
        const jwk = typeof supporterLeasePrivateJwk === "string"
          ? JSON.parse(supporterLeasePrivateJwk)
          : supporterLeasePrivateJwk;
        if (!jwk || typeof jwk !== "object" || Array.isArray(jwk)) return null;
        return globalThis.crypto.subtle.importKey(
          "jwk",
          jwk,
          { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" },
          false,
          ["sign"],
        );
      })().catch(() => {
        supporterLeaseKeyPromise = null;
        return null;
      });
    }
    return supporterLeaseKeyPromise;
  }
  const devicePack = createDevicePackMirror(fetchImpl, now);
  const effectiveUpdateStore = updateStore || imageStore;
  const effectiveUpdateCache = updateCache !== null ? updateCache : imageCache;
  const updateMemCache = new Map();
  const updateMem404 = new Map();
  const replyCache = new Map();
  const canonicalCache = new Map();
  const imageMemCache = new Map();
  let imageMemCacheBytes = 0;
  const imageMem404 = new Map();
  const supplementLocks = new Map();
  const feishuRecordSeen = new Set();
  const reserveRead = slidingQuota(normalizedReplyReadAddressLimit, HOUR);
  const reserveReplyUpstream = slidingQuota(replyReadBudget, HOUR);
  const reserveSupplementAttempt = slidingQuota(30, HOUR);
  const reserveSupplementAddress = slidingQuota(10, DAY);
  const reserveSupplementGlobal = slidingQuota(Math.max(20, normalizedGlobalHourLimit), HOUR);
  const reserveImageRead = slidingQuota(30, MINUTE);
  const reserveImageUploadAddress = slidingQuota(normalizedImageUploadAddressLimit, HOUR);
  const reserveImageOriginReadMinute = slidingQuota(normalizedOriginReadsPerMin, MINUTE);
  const reserveImageOriginReadDay = slidingQuota(normalizedOriginReadsPerDay, DAY);
  const reserveManifestRead = slidingQuota(60, MINUTE);
  const reserveSponsorCoffeeToken = slidingQuota(normalizedSponsorCoffeeLimit, HOUR);
  const reserveSponsorFounderToken = slidingQuota(normalizedSponsorFounderLimit, HOUR);
  const reserveSponsorAddressRead = slidingQuota(normalizedSponsorAddressLimit, HOUR);
  const reserveSupporterActivateIp = slidingQuota(DEFAULT_SUPPORTER_ACTIVATE_IP_HOUR_LIMIT, HOUR);
  const reserveSupporterActivateToken = slidingQuota(DEFAULT_SUPPORTER_ACTIVATE_TOKEN_HOUR_LIMIT, HOUR);
  const reserveSupporterDeactivateIp = slidingQuota(DEFAULT_SUPPORTER_DEACTIVATE_IP_HOUR_LIMIT, HOUR);
  const reserveSupporterDeactivateToken = slidingQuota(DEFAULT_SUPPORTER_DEACTIVATE_TOKEN_HOUR_LIMIT, HOUR);
  const reserveQqVipIssueIp = slidingQuota(DEFAULT_QQ_VIP_ISSUE_IP_HOUR_LIMIT, HOUR);
  const reserveQqVipIssueToken = slidingQuota(DEFAULT_QQ_VIP_ISSUE_TOKEN_HOUR_LIMIT, HOUR);
  const reserveClaimVaultFetchIp = slidingQuota(DEFAULT_CLAIM_VAULT_FETCH_IP_HOUR_LIMIT, HOUR);
  let pausedUntil = 0;
  let latestRateLimit = null;
  // The creation quota stores only address hashes, success timestamps and pending counts.
  const addresses = new Map();

  function reserve(key, at) {
    for (const [storedKey, entry] of addresses) {
      while (entry.successes.length && entry.successes[0] <= at - HOUR) entry.successes.shift();
      if (!entry.pending && !entry.successes.length) addresses.delete(storedKey);
    }
    let entry = addresses.get(key);
    if (!entry) {
      if (addresses.size >= MAX_ADDRESSES) return { retry: 3600 };
      entry = { successes: [], pending: 0 };
      addresses.set(key, entry);
    }
    if (normalizedAddressCreateLimit <= 0 || entry.successes.length + entry.pending >= normalizedAddressCreateLimit) {
      return { retry: entry.successes.length
        ? Math.max(1, Math.ceil((entry.successes[0] + HOUR - at) / 1000)) : 60 };
    }
    entry.pending++;
    return { entry };
  }

  function pauseSeconds() {
    if (!pausedUntil) return 0;
    return Math.max(0, Math.ceil((pausedUntil - now()) / 1000));
  }

  function observeRateLimit(response) {
    const remainingHeader = response.headers?.get("x-ratelimit-remaining");
    if (remainingHeader === null || remainingHeader === undefined) return;
    const remainingText = remainingHeader.trim();
    if (!/^\d+$/.test(remainingText)) return;
    const remaining = Number(remainingText);
    if (!Number.isSafeInteger(remaining)) return;
    const resetHeader = response.headers?.get("x-ratelimit-reset");
    const resetText = resetHeader === null || resetHeader === undefined ? "" : resetHeader.trim();
    let resetAt = null;
    if (/^\d+$/.test(resetText)) {
      const resetSeconds = Number(resetText);
      if (Number.isSafeInteger(resetSeconds) && resetSeconds <= Number.MAX_SAFE_INTEGER / 1000) {
        resetAt = resetSeconds * 1000;
      }
    }
    latestRateLimit = { remaining, resetAt };
  }

  function replyWatermarkActive() {
    return latestRateLimit !== null && latestRateLimit.remaining < 1000
      && (latestRateLimit.resetAt === null || latestRateLimit.resetAt > now());
  }

  function protectUpstream(response) {
    if (![403, 429].includes(response.status)) return;
    const retry = response.headers?.get("retry-after");
    const exhausted = response.headers?.get("x-ratelimit-remaining") === "0";
    if (retry == null && !exhausted) return;
    const at = now();
    const deadlines = [];
    if (retry !== null && retry !== undefined) {
      const deadline = /^\d+(\.\d+)?$/.test(retry) ? at + Number(retry) * 1000 : Date.parse(retry);
      if (Number.isFinite(deadline)) deadlines.push(deadline);
    }
    if (exhausted) {
      const reset = response.headers?.get("x-ratelimit-reset");
      if (reset !== null && /^\d+$/.test(reset)) deadlines.push(Number(reset) * 1000);
    }
    const until = deadlines.length ? Math.max(...deadlines) : at + HOUR;
    pausedUntil = Math.max(pausedUntil, Math.min(at + HOUR, until));
  }

  function logFailure(failure) {
    // Only internally generated metadata is safe; never inspect external errors.
    const { stage, status, kind } = failure instanceof RelayError
      ? failure : { stage: "unexpected", status: 0, kind: "unexpected" };
    try { log(`relay_error stage=${stage} status=${status} kind=${kind}`); } catch { /* Logging is best effort. */ }
  }

  async function githubJson(stage, url, method = "GET", body,
    { cached, allowMissing = false, replyRead = false } = {}) {
    if (pauseSeconds()) throw new RelayError(stage, 0, "paused");
    const target = new URL(url);
    if (target.origin !== "https://api.github.com" || target.username || target.password || target.hash) {
      throw new RelayError(stage, 0, "redirect");
    }
    if (replyRead && replyWatermarkActive()) throw new RelayError(stage, 0, "watermark");
    if (replyRead && reserveReplyUpstream("global", now()).retry) {
      throw new RelayError(stage, 0, "read_budget");
    }
    const controller = new AbortController();
    let timeout;
    let status = 0;
    try {
      return await Promise.race([
        new Promise((_, reject) => {
          timeout = setTimeout(() => {
            reject(new RelayError(stage, status, "timeout"));
            controller.abort();
          }, GITHUB_TIMEOUT);
        }),
        (async () => {
          let response;
          try {
            response = await fetchImpl(url, {
              method,
              redirect: "manual",
              credentials: "omit",
              headers: {
                ...(typeof token === "string" && token ? { Authorization: `Bearer ${token}` } : {}),
                Accept: "application/vnd.github+json",
                "X-GitHub-Api-Version": "2022-11-28",
                "User-Agent": "myfinder-feedback-relay",
                ...(body === undefined ? {} : { "Content-Type": "application/json" }),
                ...(cached?.etag ? { "If-None-Match": cached.etag } : {}),
              },
              signal: controller.signal,
              ...(body === undefined ? {} : { body: JSON.stringify(body) }),
            });
          } catch {
            throw new RelayError(stage, 0, "network");
          }
          status = Number.isInteger(response.status) && response.status >= 100 && response.status <= 599
            ? response.status : 0;
          observeRateLimit(response);
          if (controller.signal.aborted) {
            if (response.body) void response.body.cancel().catch(() => {});
            throw new RelayError(stage, status, "timeout");
          }
          protectUpstream(response);
          if (status === 304 && cached?.etag) {
            return { ...cached, status, etag: response.headers?.get("etag") ?? cached.etag,
              link: response.headers?.get("link") ?? cached.link };
          }
          if (status === 404 && allowMissing) return { data: null, status };
          if (status >= 300 && status < 400) throw new RelayError(stage, status, "redirect");
          if (!response.ok) throw new RelayError(stage, status, "http");
          try {
            const data = await response.json();
            controller.signal.throwIfAborted();
            return { data, status, etag: response.headers?.get("etag") ?? null,
              link: response.headers?.get("link") ?? null };
          } catch {
            throw new RelayError(stage, status, "bad_body");
          }
        })(),
      ]);
    } finally {
      clearTimeout(timeout);
    }
  }

  async function searchCount(stage, since) {
    const url = new URL("https://api.github.com/search/issues");
    url.searchParams.set("q", `repo:${repo} is:issue label:in-app-feedback created:>=${new Date(since).toISOString()}`);
    url.searchParams.set("per_page", "1");
    const { data, status } = await githubJson(stage, url.href);
    if (!Number.isSafeInteger(data?.total_count) || data.total_count < 0 || data.incomplete_results === true) {
      throw new RelayError(stage, status, "bad_body");
    }
    return data.total_count;
  }

  function issueURL(number) {
    return `https://api.github.com/repos/${repo}/issues/${number}`;
  }

  function availableIssue(issue, stage, status) {
    if (issue === null || issue?.pull_request) return false;
    if (!Array.isArray(issue?.labels)) throw new RelayError(stage, status, "bad_body");
    if (!issue.labels.some((label) => (typeof label === "string" ? label : label?.name) === "in-app-feedback")) return false;
    if (!["open", "closed"].includes(issue.state) || typeof issue.locked !== "boolean"
        || !Number.isSafeInteger(issue.comments) || issue.comments < 0
        || (issue.body !== null && typeof issue.body !== "string")) {
      throw new RelayError(stage, status, "bad_body");
    }
    return true;
  }

  function validCanonicalIssue(issue, stage, status) {
    if (!issue || typeof issue !== "object" || issue.pull_request) return false;
    if (!["open", "closed"].includes(issue.state) || typeof issue.locked !== "boolean"
        || !Number.isSafeInteger(issue.comments) || issue.comments < 0
        || (issue.body !== null && typeof issue.body !== "string")) {
      throw new RelayError(stage, status, "bad_body");
    }
    return true;
  }

  function stripCanonicalLines(text) {
    let fence = null;
    const kept = [];
    for (const rawLine of text.split(/\r?\n/)) {
      const fenceMatch = /^\s*(`{3,}|~{3,})/.exec(rawLine);
      if (fenceMatch) {
        const marker = fenceMatch[1];
        if (!fence) fence = marker;
        else if (marker[0] === fence[0] && marker.length >= fence.length && /^\s*(`{3,}|~{3,})\s*$/.test(rawLine)) fence = null;
        kept.push(rawLine);
        continue;
      }
      if (!fence && CANONICAL_LINE_RE.test(rawLine.trim())) continue;
      kept.push(rawLine);
    }
    return kept.join("\n").replace(/\n+$/, "");
  }

  function extractCanonicalNumber(comments, selfNumber) {
    const self = Number(selfNumber);
    if (!positiveInteger(self)) return null;
    let canonical = null;
    for (const comment of comments) {
      const text = comment?.body;
      if (typeof text !== "string") continue;
      const trustedMaintainer = comment.user?.id === maintainerId && !text.startsWith(SUPPLEMENT_PREFIX);
      const trustedTriage = comment.user?.id === triageBotId && text.startsWith(TRIAGE_MARKER);
      if (!trustedMaintainer && !trustedTriage) continue;
      let fence = null;
      for (const rawLine of text.split(/\r?\n/)) {
        const fenceMatch = /^\s*(`{3,}|~{3,})/.exec(rawLine);
        if (fenceMatch) {
          const marker = fenceMatch[1];
          if (!fence) fence = marker;
          else if (marker[0] === fence[0] && marker.length >= fence.length && /^\s*(`{3,}|~{3,})\s*$/.test(rawLine)) fence = null;
          continue;
        }
        if (fence) continue;
        const match = CANONICAL_LINE_RE.exec(rawLine.trim());
        if (!match) continue;
        const parsed = Number(match[1]);
        if (positiveInteger(parsed) && parsed !== self) canonical = parsed;
      }
    }
    return canonical;
  }

  function nextComments(link, number, stage, status) {
    if (!link) return null;
    for (const part of link.split(/,(?=\s*<)/)) {
      const match = /^\s*<([^>]+)>(.*)$/.exec(part);
      if (!match) throw new RelayError(stage, status, "bad_body");
      const relation = /;\s*rel\s*=\s*(?:"([^"]*)"|([^;\s,]+))/i.exec(match[2]);
      if (!(relation?.[1] ?? relation?.[2] ?? "").split(/\s+/).includes("next")) continue;
      let next;
      try { next = new URL(match[1]); } catch { throw new RelayError(stage, status, "redirect"); }
      if (next.origin !== "https://api.github.com" || next.username || next.password || next.hash
          || next.pathname !== new URL(issueURL(number) + "/comments").pathname || !next.search) {
        throw new RelayError(stage, status, "redirect");
      }
      return next.href;
    }
    return null;
  }

  async function commentsFor(number, stage, cachedPages = []) {
    let url = issueURL(number) + "/comments?per_page=100";
    const pages = [];
    const seen = new Set();
    while (url && pages.length < 3) {
      if (seen.has(url)) throw new RelayError(stage, 0, "bad_body");
      seen.add(url);
      const cached = cachedPages.find((page) => page.url === url);
      const resource = await githubJson(stage, url, "GET", undefined,
        { cached, replyRead: stage === "replies_comments" || stage === "canonical_comments" });
      if (!Array.isArray(resource.data) || resource.data.length > 100
          || resource.data.some((comment) => !comment || typeof comment !== "object"
            || (comment.body !== null && typeof comment.body !== "string"))) {
        throw new RelayError(stage, resource.status, "bad_body");
      }
      pages.push({ ...resource, url });
      // Validate even the third page's next link, but never fetch a fourth page.
      url = nextComments(resource.link, number, stage, resource.status);
    }
    return { pages, comments: pages.flatMap((page) => page.data) };
  }

  function commentId(comment, stage, status = 200) {
    if (positiveInteger(comment?.id)) return String(comment.id);
    if (typeof comment?.id === "string" && /^[1-9][0-9]*$/.exec(comment.id)?.[0] === comment.id) return comment.id;
    throw new RelayError(stage, status, "bad_body");
  }

  function commentTime(value, stage) {
    const parsed = typeof value === "string" ? Date.parse(value) : NaN;
    if (!Number.isFinite(parsed)) throw new RelayError(stage, 200, "bad_body");
    return parsed;
  }

  function publicComments(comments, { maintainerOnly = false, stage = "replies_comments" } = {}) {
    const selected = new Map();
    for (const comment of comments) {
      let text = comment.body;
      if (typeof text !== "string") continue;
      let author;
      if (comment.user?.id === maintainerId && !text.startsWith(SUPPLEMENT_PREFIX)) author = "maintainer";
      else if (!maintainerOnly && comment.user?.id === triageBotId && text.startsWith(TRIAGE_MARKER)) {
        author = "automation";
        text = text.slice(TRIAGE_MARKER.length).replace(/^\r?\n/, "");
      } else continue;
      if (text.includes("myfinder-canonical:")) {
        text = stripCanonicalLines(text);
        if (!text.trim()) continue;
      }
      if (text.includes("MF-SUP1.")) {
        text = text.replace(SUPPORTER_TOKEN_LEAK_RE, "[感谢码已隐藏，请回客户端「我的反馈」点击一键领取]");
      }
      const id = commentId(comment, stage);
      commentTime(comment.created_at, stage);
      commentTime(comment.updated_at, stage);
      const points = characters(text);
      selected.set(id, { id, createdAt: comment.created_at, updatedAt: comment.updated_at,
        author, text: points.slice(0, 4000).join(""), truncated: points.length > 4000 });
    }
    return [...selected.values()].sort((a, b) => Date.parse(a.createdAt) - Date.parse(b.createdAt)
      || (BigInt(a.id) < BigInt(b.id) ? -1 : 1)).slice(-50);
  }

  async function canonicalFor(number, { fresh = false } = {}) {
    if (pauseSeconds()) throw new RelayError("canonical_issue", 0, "paused");
    const cached = canonicalCache.get(number);
    if (!fresh && cached && cached.expires > now()) return cached.data;
    const resource = await githubJson("canonical_issue", issueURL(number), "GET", undefined,
      { cached: cached?.resource, allowMissing: true, replyRead: true });
    let pages = [];
    let data = null;
    const issue = resource.data;
    if (validCanonicalIssue(issue, "canonical_issue", resource.status)) {
      const result = await commentsFor(number, "canonical_comments", cached?.pages);
      pages = result.pages;
      data = {
        state: issue.state,
        locked: issue.locked,
        comments: publicComments(result.comments, { maintainerOnly: true, stage: "canonical_comments" }),
      };
    }
    canonicalCache.delete(number);
    canonicalCache.set(number, { resource, pages, data, expires: now() + REPLY_TTL });
    if (canonicalCache.size > 200) canonicalCache.delete(canonicalCache.keys().next().value);
    return data;
  }

  function mergeCanonicalItem(baseItem, canonical) {
    if (!canonical || baseItem.status !== "ok") return baseItem;
    const merged = new Map();
    for (const c of baseItem.comments) merged.set(c.id, c);
    for (const c of canonical.comments) if (!merged.has(c.id)) merged.set(c.id, c);
    const comments = [...merged.values()].sort((a, b) => Date.parse(a.createdAt) - Date.parse(b.createdAt)
      || (BigInt(a.id) < BigInt(b.id) ? -1 : 1)).slice(-50);
    const state = baseItem.state === "open" ? "open" : canonical.state;
    const locked = Boolean(baseItem.locked || (baseItem.state !== "open" && canonical.locked));
    return { ...baseItem, state, locked, comments };
  }

  async function repliesFor(number, { fresh = false } = {}) {
    // A live breaker takes precedence even over a fresh cache entry.
    if (pauseSeconds()) throw new RelayError("replies_issue", 0, "paused");
    const cached = replyCache.get(number);
    if (!fresh && cached && cached.expires > now()) {
      if (!cached.canonicalNumber) return cached.item;
      return mergeCanonicalItem(cached.item, await canonicalFor(cached.canonicalNumber));
    }
    const resource = await githubJson("replies_issue", issueURL(number), "GET", undefined,
      { cached: cached?.resource, allowMissing: true, replyRead: true });
    let item = { number, status: "unavailable" };
    let pages = [];
    let canonicalNumber = null;
    const issue = resource.data;
    if (availableIssue(issue, "replies_issue", resource.status)) {
      const result = await commentsFor(number, "replies_comments", cached?.pages);
      pages = result.pages;
      canonicalNumber = extractCanonicalNumber(result.comments, number);
      item = { number, status: "ok", state: issue.state, locked: issue.locked,
        canSupplement: issue.state === "open" && !issue.locked && issue.comments < 100 && replyMarker(issue.body) !== null,
        comments: publicComments(result.comments) };
    }
    replyCache.delete(number);
    replyCache.set(number, { resource, pages, item, canonicalNumber, expires: now() + REPLY_TTL });
    if (replyCache.size > 500) replyCache.delete(replyCache.keys().next().value);
    if (!canonicalNumber) return item;
    return mergeCanonicalItem(item, await canonicalFor(canonicalNumber, { fresh }));
  }

  async function replies(payload, info) {
    const key = await hashAddress(info);
    // Another request can open the breaker while address hashing is pending.
    const paused = pauseSeconds();
    if (paused) return error(503, "unavailable", { "Retry-After": String(paused) });
    const reservation = reserveRead(key, now());
    if (reservation.retry) return limited(reservation.retry);
    const fresh = payload.fresh === true;
    const items = [];
    for (const number of payload.numbers) {
      try { items.push(await repliesFor(number, { fresh })); }
      catch (failure) { logFailure(failure); items.push({ number, status: "error" }); }
    }
    return json(200, { schema: 1, items });
  }

  function publicImageOrigin() {
    const base = typeof imageBaseUrl === "string" && imageBaseUrl.trim() ? imageBaseUrl.trim() : DEFAULT_IMAGE_ORIGIN;
    let parsed;
    try { parsed = new URL(base); } catch { throw new RelayError("image_upload", 0, "invalid_origin"); }
    if (parsed.protocol !== "https:" || parsed.username || parsed.password || parsed.pathname !== "/" || parsed.search || parsed.hash) {
      throw new RelayError("image_upload", 0, "invalid_origin");
    }
    return parsed.origin;
  }

  function randomHex16() {
    const bytes = new Uint8Array(16);
    globalThis.crypto.getRandomValues(bytes);
    return Array.from(bytes, (byte) => byte.toString(16).padStart(2, "0")).join("");
  }

  async function deleteImages(keys) {
    if (!keys.length || !imageStore || typeof imageStore.delete !== "function") return;
    await Promise.allSettled(keys.map((r2Key) => imageStore.delete(r2Key)));
  }

  async function deletePrivateClaimImages(keys) {
    if (!keys.length || !effectiveUpdateStore || typeof effectiveUpdateStore.delete !== "function") return;
    await Promise.allSettled(keys.map((r2Key) => effectiveUpdateStore.delete(r2Key)));
  }

  async function uploadPrivateClaimImages(images, at) {
    if (!images.length) return { keys: [], items: [] };
    const d = new Date(at);
    const ym = `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, "0")}`;
    if (imageStore && typeof imageStore.get === "function" && typeof imageStore.put === "function") {
      await reserveMonthlyImageQuota(images, ym, at);
    }
    const keys = [];
    const items = [];
    try {
      for (const image of images) {
        const id = `${randomHex16()}.${image.ext}`;
        const r2Key = `${SUPPORTER_CLAIM_INTAKE_KEY_PREFIX}img/${ym}/${id}`;
        await effectiveUpdateStore.put(r2Key, image.bytes, {
          httpMetadata: {
            contentType: image.mime,
            cacheControl: "no-store",
          },
        });
        keys.push(r2Key);
        items.push({ id, key: r2Key, mime: image.mime, ext: image.ext, bytesLen: image.bytes.byteLength });
      }
      return { keys, items };
    } catch {
      await deletePrivateClaimImages(keys);
      throw new RelayError("image_upload", 0, "storage");
    }
  }

  function sanitizeIntakeImageList(images) {
    if (!Array.isArray(images)) return [];
    return images
      .filter((img) => img && typeof img.id === "string" && typeof img.mime === "string")
      .map((img) => ({
        id: img.id,
        mime: img.mime,
        ext: typeof img.ext === "string" ? img.ext : "",
        bytesLen: Number.isSafeInteger(img.bytesLen) ? img.bytesLen : 0,
      }));
  }

  async function handleSupporterClaimIntakeGet(request, numberText) {
    if (request.method !== "GET") return error(405, "invalid", { Allow: "GET", "Cache-Control": "no-store" });
    if (!qqBotVerifySecret || qqBotVerifySecret.length < 16) {
      return error(404, "invalid", { "Cache-Control": "no-store" });
    }
    const authHdr = (request.headers.get("authorization") || "").trim();
    const match = /^Bearer\s+(\S+)$/i.exec(authHdr);
    if (!match || !await equalHash(match[1], qqBotVerifySecret)) {
      return error(403, "denied", { "Cache-Control": "no-store" });
    }
    if (!effectiveUpdateStore || typeof effectiveUpdateStore.get !== "function") {
      return error(503, "vault_unavailable", { "Cache-Control": "no-store" });
    }
    const num = Number(numberText);
    const intakeKey = `${SUPPORTER_CLAIM_INTAKE_KEY_PREFIX}${num}.json`;
    let obj;
    try {
      obj = await effectiveUpdateStore.get(intakeKey);
    } catch {
      throw new RelayError("claim_intake_get", 503, "storage");
    }
    if (!obj) return error(404, "not_found", { "Cache-Control": "no-store" });
    let rec;
    try {
      rec = typeof obj.json === "function" ? await obj.json() : JSON.parse(await obj.text());
    } catch {
      return error(503, "vault_unavailable", { "Cache-Control": "no-store" });
    }
    const supplements = Array.isArray(rec?.supplements)
      ? rec.supplements.map((s) => ({
          requestId: typeof s?.requestId === "string" ? s.requestId : "",
          appVersion: typeof s?.appVersion === "string" ? s.appVersion : "",
          description: typeof s?.description === "string" ? s.description : "",
          images: sanitizeIntakeImageList(s?.images),
          createdAt: typeof s?.createdAt === "string" ? s.createdAt : "",
        }))
      : [];
    return json(200, {
      schema: 1,
      number: Number.isSafeInteger(rec?.number) ? rec.number : num,
      claim: typeof rec?.claim === "string" ? rec.claim : "",
      appVersion: typeof rec?.appVersion === "string" ? rec.appVersion : "",
      description: typeof rec?.description === "string" ? rec.description : "",
      images: sanitizeIntakeImageList(rec?.images),
      createdAt: typeof rec?.createdAt === "string" ? rec.createdAt : "",
      supplements,
    }, { "Cache-Control": "no-store" });
  }

  async function handleSupporterClaimIntakeImage(request, numberText, imageId) {
    if (request.method !== "GET") return error(405, "invalid", { Allow: "GET", "Cache-Control": "no-store" });
    if (!qqBotVerifySecret || qqBotVerifySecret.length < 16) {
      return error(404, "invalid", { "Cache-Control": "no-store" });
    }
    const authHdr = (request.headers.get("authorization") || "").trim();
    const match = /^Bearer\s+(\S+)$/i.exec(authHdr);
    if (!match || !await equalHash(match[1], qqBotVerifySecret)) {
      return error(403, "denied", { "Cache-Control": "no-store" });
    }
    if (!effectiveUpdateStore || typeof effectiveUpdateStore.get !== "function") {
      return error(503, "vault_unavailable", { "Cache-Control": "no-store" });
    }
    const num = Number(numberText);
    const intakeKey = `${SUPPORTER_CLAIM_INTAKE_KEY_PREFIX}${num}.json`;
    let metaObj;
    try {
      metaObj = await effectiveUpdateStore.get(intakeKey);
    } catch {
      throw new RelayError("claim_intake_get", 503, "storage");
    }
    if (!metaObj) return error(404, "not_found", { "Cache-Control": "no-store" });
    let rec;
    try {
      rec = typeof metaObj.json === "function" ? await metaObj.json() : JSON.parse(await metaObj.text());
    } catch {
      return error(503, "vault_unavailable", { "Cache-Control": "no-store" });
    }
    const allImgs = [];
    if (Array.isArray(rec?.images)) allImgs.push(...rec.images);
    if (Array.isArray(rec?.supplements)) {
      for (const s of rec.supplements) {
        if (Array.isArray(s?.images)) allImgs.push(...s.images);
      }
    }
    const found = allImgs.find((img) => img && img.id === imageId && typeof img.key === "string"
      && img.key.startsWith(`${SUPPORTER_CLAIM_INTAKE_KEY_PREFIX}img/`));
    if (!found) return error(404, "not_found", { "Cache-Control": "no-store" });
    let imgObj;
    try {
      imgObj = await effectiveUpdateStore.get(found.key);
    } catch {
      throw new RelayError("claim_intake_img_get", 503, "storage");
    }
    if (!imgObj) return error(404, "not_found", { "Cache-Control": "no-store" });
    const bytes = new Uint8Array(await imgObj.arrayBuffer());
    const contentType = found.mime || EXT_TO_MIME[found.ext] || "application/octet-stream";
    return new Response(bytes, {
      status: 200,
      headers: {
        "Content-Type": contentType,
        "X-Content-Type-Options": "nosniff",
        "Cache-Control": "no-store",
      },
    });
  }

  function scheduleBackground(context, promise) {
    const safe = Promise.resolve(promise).catch(() => {});
    if (context && typeof context.waitUntil === "function") {
      try { context.waitUntil(safe); } catch { /* Best effort background cache write. */ }
    }
  }

  function memCacheGet(r2Key, at) {
    const entry = imageMemCache.get(r2Key);
    if (!entry) return null;
    if (entry.expires <= at) {
      imageMemCache.delete(r2Key);
      imageMemCacheBytes -= entry.bytes.byteLength;
      return null;
    }
    return entry;
  }

  function memCachePut(r2Key, bytes, headers, etag, at) {
    if (!(bytes instanceof Uint8Array) || bytes.byteLength > IMAGE_MEM_CACHE_MAX_ITEM_BYTES) return;
    const existing = imageMemCache.get(r2Key);
    if (existing) {
      imageMemCache.delete(r2Key);
      imageMemCacheBytes -= existing.bytes.byteLength;
    }
    for (const [k, v] of imageMemCache) {
      if (v.expires <= at) {
        imageMemCache.delete(k);
        imageMemCacheBytes -= v.bytes.byteLength;
      }
    }
    while (imageMemCache.size >= IMAGE_MEM_CACHE_MAX_ENTRIES
        || imageMemCacheBytes + bytes.byteLength > IMAGE_MEM_CACHE_MAX_TOTAL_BYTES) {
      const oldestKey = imageMemCache.keys().next().value;
      if (oldestKey === undefined) break;
      const oldest = imageMemCache.get(oldestKey);
      imageMemCache.delete(oldestKey);
      imageMemCacheBytes -= oldest.bytes.byteLength;
    }
    if (imageMemCacheBytes + bytes.byteLength > IMAGE_MEM_CACHE_MAX_TOTAL_BYTES) return;
    imageMemCache.set(r2Key, { bytes, headers, etag, expires: at + IMAGE_MEM_CACHE_TTL });
    imageMemCacheBytes += bytes.byteLength;
  }

  function mem404Has(r2Key, at) {
    const expires = imageMem404.get(r2Key);
    if (expires === undefined) return false;
    if (expires <= at) {
      imageMem404.delete(r2Key);
      return false;
    }
    return true;
  }

  function mem404Put(r2Key, at) {
    for (const [k, exp] of imageMem404) {
      if (exp <= at) imageMem404.delete(k);
    }
    if (imageMem404.size >= IMAGE_MEM_404_MAX_ENTRIES) {
      imageMem404.delete(imageMem404.keys().next().value);
    }
    imageMem404.set(r2Key, at + IMAGE_MEM_404_TTL);
  }

  async function readMonthlyImageQuota(ym) {
    const quotaKey = `${IMAGE_QUOTA_KEY_PREFIX}${ym}.json`;
    if (!imageStore || typeof imageStore.get !== "function") {
      return { quotaKey, ym, exists: false, etag: null, images: 0, bytes: 0 };
    }
    let object;
    try {
      object = await imageStore.get(quotaKey);
    } catch {
      throw new RelayError("image_quota", 503, "storage");
    }
    if (!object) return { quotaKey, ym, exists: false, etag: null, images: 0, bytes: 0 };
    let parsed;
    try {
      parsed = await readR2Json(object);
    } catch {
      throw new RelayError("image_quota", 503, "corrupt");
    }
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)
        || !Number.isSafeInteger(parsed.images) || parsed.images < 0
        || !Number.isSafeInteger(parsed.bytes) || parsed.bytes < 0) {
      throw new RelayError("image_quota", 503, "corrupt");
    }
    const rawEtag = typeof object.etag === "string" && object.etag
      ? object.etag.replace(/^"+|"+$/g, "")
      : typeof object.httpEtag === "string" && object.httpEtag
        ? object.httpEtag.replace(/^W\//, "").replace(/^"+|"+$/g, "")
        : null;
    return { quotaKey, ym, exists: true, etag: rawEtag, images: parsed.images, bytes: parsed.bytes };
  }

  // Atomically reserve monthly image quota in R2 using conditional PUT (CAS) before any image PUT.
  // Reservations are intentionally conservative and never decremented on downstream failure so
  // uncertain GitHub outcomes can never cause undercounting.
  async function reserveMonthlyImageQuota(images, ym, at) {
    const batchImages = images.length;
    const batchBytes = images.reduce((sum, image) => sum + image.bytes.byteLength, 0);
    if (normalizedMonthlyImageCountLimit <= 0 || normalizedMonthlyImageBytesLimit <= 0) {
      throw new RelayError("image_quota", 503, "quota_exceeded");
    }
    for (let attempt = 0; attempt < IMAGE_QUOTA_CAS_RETRIES; attempt++) {
      const current = await readMonthlyImageQuota(ym);
      if (current.images + batchImages > normalizedMonthlyImageCountLimit
          || current.bytes + batchBytes > normalizedMonthlyImageBytesLimit) {
        throw new RelayError("image_quota", 503, "quota_exceeded");
      }
      const nextRecord = JSON.stringify({
        images: current.images + batchImages,
        bytes: current.bytes + batchBytes,
        updatedAt: new Date(at).toISOString(),
      });
      const onlyIf = current.exists
        ? (current.etag ? { etagMatches: current.etag } : undefined)
        : { etagDoesNotMatch: "*" };
      let written;
      try {
        written = await imageStore.put(current.quotaKey, new TextEncoder().encode(nextRecord), {
          httpMetadata: { contentType: "application/json; charset=utf-8" },
          ...(onlyIf ? { onlyIf } : {}),
        });
      } catch {
        throw new RelayError("image_quota", 503, "storage");
      }
      // In R2, conditional PUT returns null when the precondition fails due to a concurrent update.
      if (written !== null) {
        return { quotaKey: current.quotaKey, ym, batchImages, batchBytes, at };
      }
    }
    throw new RelayError("image_quota", 503, "contention");
  }

  async function uploadImages(images, origin, at) {
    if (!images.length) return { keys: [], urls: [] };
    const d = new Date(at);
    const ym = `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, "0")}`;
    await reserveMonthlyImageQuota(images, ym, at);
    const keys = [];
    const urls = [];
    try {
      for (const image of images) {
        const suffix = `${ym}/${randomHex16()}.${image.ext}`;
        const r2Key = IMAGE_KEY_PREFIX + suffix;
        await imageStore.put(r2Key, image.bytes, {
          httpMetadata: {
            contentType: image.mime,
            cacheControl: IMAGE_CACHE_CONTROL,
          },
        });
        keys.push(r2Key);
        urls.push(`${origin}${IMAGE_ROUTE_PREFIX}${suffix}`);
      }
      return { keys, urls };
    } catch {
      await deleteImages(keys);
      throw new RelayError("image_upload", 0, "storage");
    }
  }

  function isDefiniteGithubRejection(failure) {
    return failure instanceof RelayError && (
      failure.kind === "paused"
      || failure.kind === "redirect"
      || (failure.kind === "http" && failure.status >= 400 && failure.status < 500 && failure.status !== 408)
    );
  }

  async function serveImage(request, info, rawSuffix, context = {}) {
    const match = IMAGE_PATH_PATTERN.exec(rawSuffix);
    if (!match || match[0] !== rawSuffix) return error(404, "invalid");
    if (request.method !== "GET" && request.method !== "HEAD") {
      return error(405, "invalid", { Allow: "GET, HEAD" });
    }
    if (!imageStore || typeof imageStore.get !== "function") return error(404, "invalid");
    const key = await hashAddress(info);
    const at = now();
    const reservation = reserveImageRead(key, at);
    if (reservation.retry) return limited(reservation.retry);

    const r2Key = IMAGE_KEY_PREFIX + rawSuffix;
    // 1) Bounded per-isolate memory cache (works even on *.workers.dev where caches.default may be a no-op).
    if (mem404Has(r2Key, at)) return error(404, "invalid");
    const memHit = memCacheGet(r2Key, at);
    if (memHit) {
      if (matchesETag(request.headers.get("if-none-match"), memHit.etag)) {
        return new Response(null, { status: 304, headers: memHit.headers });
      }
      if (request.method === "HEAD") {
        return new Response(null, { status: 200, headers: memHit.headers });
      }
      return new Response(memHit.bytes, { status: 200, headers: memHit.headers });
    }

    // 2) Optional Cloudflare Edge Cache (best-effort; never breaks on exception).
    const cacheKey = new Request(`https://image-cache.internal${IMAGE_ROUTE_PREFIX}${rawSuffix}`, { method: "GET" });
    if (imageCache && typeof imageCache.match === "function") {
      let cached = null;
      try { cached = await imageCache.match(cacheKey); } catch { cached = null; }
      if (cached) {
        if (cached.status === 404) {
          if (cached.body && typeof cached.body.cancel === "function") void cached.body.cancel().catch(() => {});
          return error(404, "invalid");
        }
        if (cached.status === 200) {
          const cachedHeaders = new Headers(cached.headers);
          const cachedEtag = cachedHeaders.get("etag");
          if (matchesETag(request.headers.get("if-none-match"), cachedEtag)) {
            if (cached.body && typeof cached.body.cancel === "function") void cached.body.cancel().catch(() => {});
            return new Response(null, { status: 304, headers: cachedHeaders });
          }
          if (request.method === "HEAD") {
            if (cached.body && typeof cached.body.cancel === "function") void cached.body.cancel().catch(() => {});
            return new Response(null, { status: 200, headers: cachedHeaders });
          }
          return new Response(cached.body, { status: 200, headers: cachedHeaders });
        }
      }
    }

    const originMinute = reserveImageOriginReadMinute("global", at);
    if (originMinute.retry) return limited(originMinute.retry);
    const originDay = reserveImageOriginReadDay("global", at);
    if (originDay.retry) {
      originMinute.release();
      return limited(originDay.retry);
    }

    const ext = match[3];
    let object;
    try {
      object = request.method === "HEAD" && typeof imageStore.head === "function"
        ? await imageStore.head(r2Key) : await imageStore.get(r2Key);
    } catch {
      throw new RelayError("image_read", 0, "storage");
    }
    if (!object) {
      mem404Put(r2Key, now());
      if (imageCache && typeof imageCache.put === "function") {
        scheduleBackground(context, imageCache.put(cacheKey, new Response(null, {
          status: 404,
          headers: { "Cache-Control": IMAGE_NOT_FOUND_CACHE_CONTROL },
        })));
      }
      return error(404, "invalid");
    }
    const etag = object.httpEtag || (typeof object.etag === "string" && object.etag ? `"${object.etag.replace(/^"+|"+$/g, "")}"` : null);
    const headers = {
      "Content-Type": EXT_TO_MIME[ext],
      "Cache-Control": IMAGE_CACHE_CONTROL,
      "X-Content-Type-Options": "nosniff",
      "Content-Security-Policy": "default-src 'none'; sandbox",
      ...(etag ? { ETag: etag } : {}),
      ...(Number.isSafeInteger(object.size) && object.size >= 0 ? { "Content-Length": String(object.size) } : {}),
    };
    if (matchesETag(request.headers.get("if-none-match"), etag)) {
      if (object.body && typeof object.body.cancel === "function") void object.body.cancel().catch(() => {});
      return new Response(null, { status: 304, headers });
    }
    if (request.method === "HEAD") {
      if (object.body && typeof object.body.cancel === "function") void object.body.cancel().catch(() => {});
      return new Response(null, { status: 200, headers });
    }
    let body = object.body !== undefined ? object.body : typeof object.arrayBuffer === "function" ? await object.arrayBuffer() : null;
    if (body === null) return error(404, "invalid");
    if (body instanceof Uint8Array && body.byteLength <= IMAGE_MEM_CACHE_MAX_ITEM_BYTES) {
      memCachePut(r2Key, new Uint8Array(body), headers, etag, now());
    } else if (Number.isSafeInteger(object.size) && object.size <= IMAGE_MEM_CACHE_MAX_ITEM_BYTES) {
      const buf = new Uint8Array(await new Response(body).arrayBuffer());
      memCachePut(r2Key, buf, headers, etag, now());
      body = buf;
    }
    const response = new Response(body, { status: 200, headers });
    if (imageCache && typeof imageCache.put === "function") {
      scheduleBackground(context, imageCache.put(cacheKey, response.clone()));
    }
    return response;
  }

  async function readR2BoundedBytes(object, maxBytes, stage) {
    if (Number.isSafeInteger(object.size) && object.size > maxBytes) {
      if (object.body && typeof object.body.cancel === "function") void object.body.cancel().catch(() => {});
      throw new RelayError(stage, 0, "too_large");
    }
    if (object.body instanceof Uint8Array) {
      if (object.body.byteLength > maxBytes) throw new RelayError(stage, 0, "too_large");
      return new Uint8Array(object.body);
    }
    if (object.body && typeof object.body.getReader === "function") {
      const reader = object.body.getReader();
      const chunks = [];
      let total = 0;
      try {
        while (true) {
          const { done, value } = await reader.read();
          if (done) break;
          if (value && value.byteLength) {
            total += value.byteLength;
            if (total > maxBytes) {
              void reader.cancel().catch(() => {});
              throw new RelayError(stage, 0, "too_large");
            }
            chunks.push(value);
          }
        }
      } finally {
        reader.releaseLock();
      }
      const out = new Uint8Array(total);
      let offset = 0;
      for (const chunk of chunks) {
        out.set(chunk, offset);
        offset += chunk.byteLength;
      }
      return out;
    }
    if (typeof object.arrayBuffer === "function") {
      const buf = new Uint8Array(await object.arrayBuffer());
      if (buf.byteLength > maxBytes) throw new RelayError(stage, 0, "too_large");
      return buf;
    }
    return null;
  }

  function decodeBase64Bytes(b64, maxBytes) {
    if (typeof b64 !== "string") return null;
    const clean = b64.trim();
    if (!clean || clean.length % 4 !== 0 || !/^[A-Za-z0-9+/]+={0,2}$/.test(clean)) return null;
    try {
      const binary = atob(clean);
      if (binary.length === 0 || binary.length > maxBytes) return null;
      const out = new Uint8Array(binary.length);
      for (let i = 0; i < binary.length; i++) out[i] = binary.charCodeAt(i);
      return out;
    } catch {
      return null;
    }
  }

  function parseSignedManifestEnvelope(bytes) {
    if (!bytes || bytes.byteLength === 0) return null;
    let parsed;
    try {
      parsed = JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(bytes));
    } catch {
      return null;
    }
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed) || parsed.schema !== 1) return null;
    const manifestBytes = decodeBase64Bytes(parsed.manifest_b64, UPDATE_MANIFEST_FILES["latest.json"].maxBytes);
    const sigBytes = decodeBase64Bytes(parsed.sig_b64, UPDATE_MANIFEST_FILES["latest.json.sig"].maxBytes);
    if (!manifestBytes || !sigBytes) return null;
    return { manifestBytes, sigBytes };
  }

  function deriveBundlePartETag(bundleEtag, suffix) {
    if (typeof bundleEtag !== "string" || !bundleEtag) return null;
    const raw = bundleEtag.trim();
    const isWeak = /^W\//i.test(raw);
    const inner = (isWeak ? raw.slice(2) : raw).replace(/^"+|"+$/g, "");
    if (!inner) return null;
    return `${isWeak ? "W/" : ""}"${inner}-${suffix}"`;
  }

  async function fetchUpdateManifestObject(targetName, isHead, context, at) {
    const spec = UPDATE_MANIFEST_FILES[targetName];
    const r2Key = `${UPDATE_MANIFEST_KEY_PREFIX}${targetName}`;
    const negExp = updateMem404.get(r2Key);
    if (negExp !== undefined) {
      if (negExp > at) return { status: 404 };
      updateMem404.delete(r2Key);
    }
    const memEntry = updateMemCache.get(r2Key);
    if (memEntry) {
      if (memEntry.expires > at) {
        return {
          status: 200,
          bytes: memEntry.bytes,
          headers: memEntry.headers,
          etag: memEntry.etag,
          size: memEntry.bytes.byteLength,
          fromHead: false,
        };
      }
      updateMemCache.delete(r2Key);
    }

    const cacheKey = new Request(`https://update-cache.internal${UPDATE_MANIFEST_PREFIX}${targetName}`, { method: "GET" });
    if (effectiveUpdateCache && typeof effectiveUpdateCache.match === "function") {
      let cached = null;
      try { cached = await effectiveUpdateCache.match(cacheKey); } catch { cached = null; }
      if (cached) {
        if (cached.status === 404) {
          if (cached.body && typeof cached.body.cancel === "function") void cached.body.cancel().catch(() => {});
          return { status: 404 };
        }
        if (cached.status === 200) {
          const cachedHeaders = new Headers(cached.headers);
          const cachedEtag = cachedHeaders.get("etag");
          if (isHead) {
            if (cached.body && typeof cached.body.cancel === "function") void cached.body.cancel().catch(() => {});
            const sizeHdr = cachedHeaders.get("content-length");
            return {
              status: 200,
              headers: cachedHeaders,
              etag: cachedEtag,
              size: sizeHdr && /^\d+$/.test(sizeHdr) ? Number(sizeHdr) : undefined,
              fromHead: true,
            };
          }
          const bytes = new Uint8Array(await cached.arrayBuffer());
          return {
            status: 200,
            bytes,
            headers: cachedHeaders,
            etag: cachedEtag,
            size: bytes.byteLength,
            fromHead: false,
          };
        }
      }
    }

    let object;
    try {
      object = isHead && typeof effectiveUpdateStore.head === "function"
        ? await effectiveUpdateStore.head(r2Key) : await effectiveUpdateStore.get(r2Key);
    } catch {
      throw new RelayError("update_manifest", 0, "storage");
    }
    if (!object) {
      updateMem404.set(r2Key, now() + UPDATE_MANIFEST_404_TTL);
      if (effectiveUpdateCache && typeof effectiveUpdateCache.put === "function") {
        scheduleBackground(context, effectiveUpdateCache.put(cacheKey, new Response(null, {
          status: 404,
          headers: { "Cache-Control": UPDATE_MANIFEST_NOT_FOUND_CACHE_CONTROL },
        })));
      }
      return { status: 404 };
    }
    if (Number.isSafeInteger(object.size) && object.size > spec.maxBytes) {
      if (object.body && typeof object.body.cancel === "function") void object.body.cancel().catch(() => {});
      throw new RelayError("update_manifest", 0, "too_large");
    }

    const etag = object.httpEtag || (typeof object.etag === "string" && object.etag ? `"${object.etag.replace(/^"+|"+$/g, "")}"` : null);
    if (isHead) {
      if (object.body && typeof object.body.cancel === "function") void object.body.cancel().catch(() => {});
      const headHeaders = {
        "Content-Type": spec.contentType,
        "Cache-Control": UPDATE_MANIFEST_CACHE_CONTROL,
        "X-Content-Type-Options": "nosniff",
        "Content-Security-Policy": "default-src 'none'; sandbox",
        ...(etag ? { ETag: etag } : {}),
        ...(Number.isSafeInteger(object.size) && object.size >= 0 ? { "Content-Length": String(object.size) } : {}),
      };
      return { status: 200, headers: headHeaders, etag, size: object.size, fromHead: true };
    }

    const bytes = await readR2BoundedBytes(object, spec.maxBytes, "update_manifest");
    if (bytes === null) return { status: 404 };
    const headers = {
      "Content-Type": spec.contentType,
      "Cache-Control": UPDATE_MANIFEST_CACHE_CONTROL,
      "X-Content-Type-Options": "nosniff",
      "Content-Security-Policy": "default-src 'none'; sandbox",
      "Content-Length": String(bytes.byteLength),
      ...(etag ? { ETag: etag } : {}),
    };
    const storedBytes = new Uint8Array(bytes);
    updateMemCache.set(r2Key, { bytes: storedBytes, headers, etag, expires: now() + UPDATE_MANIFEST_MEM_TTL });
    if (effectiveUpdateCache && typeof effectiveUpdateCache.put === "function") {
      scheduleBackground(context, effectiveUpdateCache.put(cacheKey, new Response(storedBytes, { status: 200, headers })));
    }
    return { status: 200, bytes: storedBytes, headers, etag, size: storedBytes.byteLength, fromHead: false };
  }

  async function serveUpdateManifest(request, info, rawName, context = {}) {
    if (!Object.prototype.hasOwnProperty.call(UPDATE_MANIFEST_FILES, rawName)) {
      return error(404, "invalid");
    }
    if (request.method !== "GET" && request.method !== "HEAD") {
      return error(405, "invalid", { Allow: "GET, HEAD" });
    }
    if (!effectiveUpdateStore || typeof effectiveUpdateStore.get !== "function") {
      return error(404, "invalid");
    }
    const spec = UPDATE_MANIFEST_FILES[rawName];
    const key = await hashAddress(info);
    const at = now();
    const reservation = reserveManifestRead(key, at);
    if (reservation.retry) return limited(reservation.retry);

    const isHead = request.method === "HEAD";
    const ifNoneMatch = request.headers.get("if-none-match");

    // 优先通过单对象原子包 latest.signed.json 拆出 latest.json / latest.json.sig，避免双对象错窗。
    if (rawName === "latest.json" || rawName === "latest.json.sig") {
      let bundle = null;
      try {
        bundle = await fetchUpdateManifestObject(UPDATE_SIGNED_BUNDLE_NAME, false, context, at);
      } catch {
        bundle = null;
      }
      if (bundle && bundle.status === 200 && bundle.bytes) {
        const unpacked = parseSignedManifestEnvelope(bundle.bytes);
        if (unpacked) {
          const partBytes = rawName === "latest.json" ? unpacked.manifestBytes : unpacked.sigBytes;
          const partEtag = deriveBundlePartETag(bundle.etag, rawName === "latest.json" ? "m" : "s");
          const partHeaders = {
            "Content-Type": spec.contentType,
            "Cache-Control": UPDATE_MANIFEST_CACHE_CONTROL,
            "X-Content-Type-Options": "nosniff",
            "Content-Security-Policy": "default-src 'none'; sandbox",
            "Content-Length": String(partBytes.byteLength),
            ...(partEtag ? { ETag: partEtag } : {}),
          };
          if (matchesETag(ifNoneMatch, partEtag)) {
            return new Response(null, { status: 304, headers: partHeaders });
          }
          if (isHead) {
            return new Response(null, { status: 200, headers: partHeaders });
          }
          return new Response(partBytes, { status: 200, headers: partHeaders });
        }
      }
    }

    const result = await fetchUpdateManifestObject(rawName, isHead, context, at);
    if (result.status === 404) return error(404, "invalid");
    if (matchesETag(ifNoneMatch, result.etag)) {
      return new Response(null, { status: 304, headers: result.headers });
    }
    if (isHead) {
      return new Response(null, { status: 200, headers: result.headers });
    }
    return new Response(result.bytes, { status: 200, headers: result.headers });
  }

  function resolvePackageEtag(obj, totalSize) {
    if (obj && typeof obj.httpEtag === "string" && obj.httpEtag) return obj.httpEtag;
    if (obj && typeof obj.etag === "string" && obj.etag) return `"${obj.etag.replace(/^"+|"+$/g, "")}"`;
    if (Number.isSafeInteger(totalSize) && totalSize >= 0) return `"sz-${totalSize}"`;
    return null;
  }

  function matchesIfRange(ifRangeHeader, etag) {
    if (!ifRangeHeader) return true;
    const raw = ifRangeHeader.trim();
    if (!raw || !etag) return false;
    const norm = (v) => v.trim().replace(/^W\//i, "");
    return norm(raw) === norm(etag);
  }

  function parseSingleByteRange(rangeHeader, totalSize) {
    if (!rangeHeader || !Number.isSafeInteger(totalSize) || totalSize <= 0) return null;
    const trimmed = rangeHeader.trim();
    if (!/^bytes=/i.test(trimmed)) return null;
    const spec = trimmed.slice(6).trim();
    // Multi-range requests fall back to full 200 per RFC 7233 fallback compatibility.
    if (!spec || spec.includes(",")) return null;
    const dash = spec.indexOf("-");
    if (dash < 0) return { unsatisfiable: true };
    const startPart = spec.slice(0, dash).trim();
    const endPart = spec.slice(dash + 1).trim();
    if (startPart === "" && endPart === "") return { unsatisfiable: true };
    if (startPart === "") {
      if (!/^\d+$/.test(endPart)) return { unsatisfiable: true };
      const suffix = Number(endPart);
      if (!Number.isSafeInteger(suffix) || suffix <= 0) return { unsatisfiable: true };
      const length = Math.min(suffix, totalSize);
      return { start: totalSize - length, end: totalSize - 1, length };
    }
    if (!/^\d+$/.test(startPart)) return { unsatisfiable: true };
    const start = Number(startPart);
    if (!Number.isSafeInteger(start) || start < 0 || start >= totalSize) return { unsatisfiable: true };
    let end = totalSize - 1;
    if (endPart !== "") {
      if (!/^\d+$/.test(endPart)) return { unsatisfiable: true };
      const parsedEnd = Number(endPart);
      if (!Number.isSafeInteger(parsedEnd) || parsedEnd < start) return { unsatisfiable: true };
      end = Math.min(parsedEnd, totalSize - 1);
    }
    return { start, end, length: end - start + 1 };
  }

  async function serveSponsorPackage(request, info, rawRest) {
    const respond = (res) => devicePackResponse(res, request.method);
    const spec = parseSponsorPackagePath(rawRest);
    if (!spec) {
      return respond(error(404, "invalid", { "Cache-Control": "no-store" }));
    }
    if (request.method !== "GET" && request.method !== "HEAD") {
      return respond(error(405, "invalid", { Allow: "GET, HEAD", "Cache-Control": "no-store" }));
    }
    if (!effectiveUpdateStore || typeof effectiveUpdateStore.get !== "function") {
      return respond(error(404, "invalid", { "Cache-Control": "no-store" }));
    }
    const auth = await verifySupporterToken(request.headers.get("x-myfinder-supporter"));
    if (!auth.ok) {
      return respond(error(auth.status, auth.code, {
        "Cache-Control": "no-store",
        Vary: SPONSOR_VARY_HEADER,
      }));
    }
    if (auth.maxDevices > 0) {
      const deviceId = (request.headers.get("x-myfinder-device") || "").trim().toLowerCase();
      if (!DEVICE_ID_RE.test(deviceId)) {
        return respond(error(403, "device_not_bound", {
          "Cache-Control": "no-store",
          Vary: SPONSOR_VARY_HEADER,
        }));
      }
      const binding = await readSupporterBinding(auth.tokenHash);
      if (!binding.exists || !binding.devices.some((d) => d.deviceId === deviceId)) {
        return respond(error(403, "device_not_bound", {
          "Cache-Control": "no-store",
          Vary: SPONSOR_VARY_HEADER,
        }));
      }
    }
    const at = now();
    const addrKey = await hashAddress(info);
    const reserveToken = auth.tier === "founder" ? reserveSponsorFounderToken : reserveSponsorCoffeeToken;
    const tokenReservation = reserveToken(auth.tokenHash, at);
    if (tokenReservation.retry) {
      return respond(error(429, "rate_limited", {
        "Retry-After": String(tokenReservation.retry),
        "Cache-Control": "no-store",
        Vary: SPONSOR_VARY_HEADER,
      }));
    }
    const addressReservation = reserveSponsorAddressRead(addrKey, at);
    if (addressReservation.retry) {
      tokenReservation.release();
      return respond(error(429, "rate_limited", {
        "Retry-After": String(addressReservation.retry),
        "Cache-Control": "no-store",
        Vary: SPONSOR_VARY_HEADER,
      }));
    }

    const rangeHeader = request.method === "GET" ? request.headers.get("range") : null;
    if (rangeHeader && typeof effectiveUpdateStore.head === "function") {
      let meta;
      try {
        meta = await effectiveUpdateStore.head(spec.r2Key);
      } catch {
        tokenReservation.release();
        addressReservation.release();
        throw new RelayError("sponsor_package", 0, "storage");
      }
      if (!meta) {
        return respond(error(404, "invalid", {
          "Cache-Control": "no-store",
          Vary: SPONSOR_VARY_HEADER,
        }));
      }
      if (Number.isSafeInteger(meta.size) && meta.size > spec.maxBytes) {
        throw new RelayError("sponsor_package", 0, "too_large");
      }
      const totalSize = Number.isSafeInteger(meta.size) && meta.size >= 0 ? meta.size : -1;
      const metaEtag = resolvePackageEtag(meta, totalSize);
      const ifRange = request.headers.get("if-range");
      if (totalSize > 0 && matchesIfRange(ifRange, metaEtag)) {
        const parsedRange = parseSingleByteRange(rangeHeader, totalSize);
        if (parsedRange && parsedRange.unsatisfiable) {
          return new Response(null, {
            status: 416,
            headers: {
              "Content-Range": `bytes */${totalSize}`,
              "Accept-Ranges": "bytes",
              "Cache-Control": "private, no-store",
              Vary: SPONSOR_VARY_HEADER,
              "X-Content-Type-Options": "nosniff",
              ...(metaEtag ? { ETag: metaEtag } : {}),
            },
          });
        }
        if (parsedRange) {
          let partial;
          try {
            partial = await effectiveUpdateStore.get(spec.r2Key, {
              range: { offset: parsedRange.start, length: parsedRange.length },
            });
          } catch {
            tokenReservation.release();
            addressReservation.release();
            throw new RelayError("sponsor_package", 0, "storage");
          }
          if (!partial || partial.body === undefined || partial.body === null) {
            return error(404, "invalid", { "Cache-Control": "no-store", Vary: SPONSOR_VARY_HEADER });
          }
          const partialEtag = resolvePackageEtag(partial, totalSize) || metaEtag;
          const partialHeaders = {
            "Content-Type": spec.contentType,
            "Cache-Control": "private, no-store",
            Vary: SPONSOR_VARY_HEADER,
            "X-Content-Type-Options": "nosniff",
            "Content-Security-Policy": "default-src 'none'; sandbox",
            "Accept-Ranges": "bytes",
            "Content-Range": `bytes ${parsedRange.start}-${parsedRange.end}/${totalSize}`,
            "Content-Length": String(parsedRange.length),
            ...(partialEtag ? { ETag: partialEtag } : {}),
            ...(spec.attachment ? { "Content-Disposition": `attachment; filename="${spec.filename}"` } : {}),
          };
          return new Response(partial.body, { status: 206, headers: partialHeaders });
        }
      }
    }

    let object;
    try {
      object = request.method === "HEAD" && typeof effectiveUpdateStore.head === "function"
        ? await effectiveUpdateStore.head(spec.r2Key)
        : await effectiveUpdateStore.get(spec.r2Key);
    } catch {
      tokenReservation.release();
      addressReservation.release();
      throw new RelayError("sponsor_package", 0, "storage");
    }
    if (!object) {
      return respond(error(404, "invalid", {
        "Cache-Control": "no-store",
        Vary: SPONSOR_VARY_HEADER,
      }));
    }
    if (Number.isSafeInteger(object.size) && object.size > spec.maxBytes) {
      if (object.body && typeof object.body.cancel === "function") void object.body.cancel().catch(() => {});
      throw new RelayError("sponsor_package", 0, "too_large");
    }

    const etag = resolvePackageEtag(object, object.size);
    const headers = {
      "Content-Type": spec.contentType,
      "Cache-Control": "private, no-store",
      Vary: SPONSOR_VARY_HEADER,
      "X-Content-Type-Options": "nosniff",
      "Content-Security-Policy": "default-src 'none'; sandbox",
      "Accept-Ranges": "bytes",
      ...(etag ? { ETag: etag } : {}),
      ...(Number.isSafeInteger(object.size) && object.size >= 0 ? { "Content-Length": String(object.size) } : {}),
      ...(spec.attachment ? { "Content-Disposition": `attachment; filename="${spec.filename}"` } : {}),
    };
    if (request.method === "HEAD") {
      if (object.body && typeof object.body.cancel === "function") void object.body.cancel().catch(() => {});
      return new Response(null, { status: 200, headers });
    }
    if (object.body === undefined || object.body === null) {
      return error(404, "invalid", { "Cache-Control": "no-store", Vary: SPONSOR_VARY_HEADER });
    }
    return new Response(object.body, { status: 200, headers });
  }

  function extractR2RawEtag(object) {
    if (!object) return null;
    if (typeof object.etag === "string" && object.etag) return object.etag.replace(/^"+|"+$/g, "");
    if (typeof object.httpEtag === "string" && object.httpEtag) {
      return object.httpEtag.replace(/^W\//, "").replace(/^"+|"+$/g, "");
    }
    return null;
  }

  async function readSupporterBinding(tokenHash) {
    const bindingKey = `${SUPPORTER_BINDING_KEY_PREFIX}${tokenHash}.json`;
    if (!effectiveUpdateStore || typeof effectiveUpdateStore.get !== "function") {
      throw new RelayError("supporter_binding", 503, "storage");
    }
    let object;
    try {
      object = await effectiveUpdateStore.get(bindingKey);
    } catch {
      throw new RelayError("supporter_binding", 503, "storage");
    }
    if (!object) {
      return {
        bindingKey,
        exists: false,
        etag: null,
        maxDevices: 0,
        devices: [],
        lastUnbindAt: null,
        unbindCount: 0,
      };
    }
    let parsed;
    try {
      parsed = await readR2Json(object);
    } catch {
      throw new RelayError("supporter_binding", 503, "corrupt");
    }
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed) || !Array.isArray(parsed.devices)) {
      throw new RelayError("supporter_binding", 503, "corrupt");
    }
    const devices = parsed.devices
      .filter((d) => d && typeof d === "object" && typeof d.deviceId === "string" && DEVICE_ID_RE.test(d.deviceId))
      .map((d) => ({
        deviceId: d.deviceId,
        firstBoundAt: typeof d.firstBoundAt === "string" ? d.firstBoundAt : null,
        lastSeenAt: typeof d.lastSeenAt === "string" ? d.lastSeenAt : null,
      }));
    return {
      bindingKey,
      exists: true,
      etag: extractR2RawEtag(object),
      maxDevices: Number.isSafeInteger(parsed.maxDevices) && parsed.maxDevices > 0 ? parsed.maxDevices : 0,
      devices,
      lastUnbindAt: typeof parsed.lastUnbindAt === "string" ? parsed.lastUnbindAt : null,
      unbindCount: Number.isSafeInteger(parsed.unbindCount) && parsed.unbindCount >= 0 ? parsed.unbindCount : 0,
    };
  }

  async function readSupporterActivationPayload(request) {
    const length = request.headers.get("content-length");
    if (length !== null) {
      if (!/^\d+$/.test(length)) return { failure: error(400, "invalid", { "Cache-Control": "no-store" }) };
      if (Number(length) > SUPPORTER_ACTIVATION_MAX_BODY_BYTES) {
        return { failure: error(413, "too_large", { "Cache-Control": "no-store" }) };
      }
    }
    const type = request.headers.get("content-type")?.split(";", 1)[0].trim().toLowerCase();
    if (type !== "application/json" || !request.body) {
      return { failure: error(400, "invalid", { "Cache-Control": "no-store" }) };
    }
    const reader = request.body.getReader();
    const chunks = [];
    let size = 0;
    let payload;
    try {
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        size += value.byteLength;
        if (size > SUPPORTER_ACTIVATION_MAX_BODY_BYTES) {
          void reader.cancel().catch(() => {});
          return { failure: error(413, "too_large", { "Cache-Control": "no-store" }) };
        }
        chunks.push(value);
      }
      const bytes = new Uint8Array(size);
      let offset = 0;
      for (const chunk of chunks) { bytes.set(chunk, offset); offset += chunk.byteLength; }
      payload = JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(bytes));
    } catch {
      return { failure: error(400, "invalid", { "Cache-Control": "no-store" }) };
    } finally {
      reader.releaseLock();
    }
    const expected = ["schema", "token", "deviceId"];
    if (!payload || typeof payload !== "object" || Array.isArray(payload)
        || Object.keys(payload).length !== expected.length
        || !expected.every((k) => Object.hasOwn(payload, k))
        || payload.schema !== 1
        || typeof payload.token !== "string"
        || typeof payload.deviceId !== "string") {
      return { failure: error(400, "invalid", { "Cache-Control": "no-store" }) };
    }
    const deviceId = payload.deviceId.trim().toLowerCase();
    if (!DEVICE_ID_RE.test(deviceId)) {
      return { failure: error(400, "invalid", { "Cache-Control": "no-store" }) };
    }
    return { token: payload.token, deviceId };
  }

  async function signSupporterLease(privateKey, payloadObj) {
    const payloadBytes = new TextEncoder().encode(JSON.stringify(payloadObj));
    const sig = new Uint8Array(await globalThis.crypto.subtle.sign("RSASSA-PKCS1-v1_5", privateKey, payloadBytes));
    return `${SUPPORTER_LEASE_PREFIX}${encodeBase64Url(payloadBytes)}.${encodeBase64Url(sig)}`;
  }

  async function handleSupporterActivate(request, info) {
    if (request.method !== "POST") return error(405, "invalid", { Allow: "POST", "Cache-Control": "no-store" });
    if (!effectiveUpdateStore || typeof effectiveUpdateStore.get !== "function" || typeof effectiveUpdateStore.put !== "function") {
      return error(503, "lease_unavailable", { "Cache-Control": "no-store" });
    }
    const addrKey = await hashAddress(info);
    const at = now();
    const ipRes = reserveSupporterActivateIp(addrKey, at);
    if (ipRes.retry) return error(429, "rate_limited", { "Retry-After": String(ipRes.retry), "Cache-Control": "no-store" });
    const parsed = await readSupporterActivationPayload(request);
    if (parsed.failure) { ipRes.release(); return parsed.failure; }
    const auth = await verifySupporterToken(parsed.token, { requireDirectTier: false });
    if (!auth.ok) {
      return error(auth.status, auth.code, { "Cache-Control": "no-store" });
    }
    const tokRes = reserveSupporterActivateToken(auth.tokenHash, at);
    if (tokRes.retry) return error(429, "rate_limited", { "Retry-After": String(tokRes.retry), "Cache-Control": "no-store" });
    const leaseKey = await getSupporterLeaseKey();
    if (!leaseKey) {
      return error(503, "lease_unavailable", { "Cache-Control": "no-store" });
    }
    const effectiveMax = auth.maxDevices > 0 ? auth.maxDevices : (auth.tier === "founder" ? 5 : 3);
    const nowIso = new Date(at).toISOString();
    let finalDevices = null;
    let alreadyBound = false;
    for (let attempt = 0; attempt < SUPPORTER_BINDING_CAS_RETRIES; attempt++) {
      const current = await readSupporterBinding(auth.tokenHash);
      const nextDevices = current.devices.map((d) => ({ ...d }));
      const idx = nextDevices.findIndex((d) => d.deviceId === parsed.deviceId);
      if (idx >= 0) {
        alreadyBound = true;
        nextDevices[idx].lastSeenAt = nowIso;
      } else {
        if (nextDevices.length >= effectiveMax) {
          return json(403, { error: "device_limit_reached", maxDevices: effectiveMax, usedDevices: nextDevices.length }, { "Cache-Control": "no-store" });
        }
        alreadyBound = false;
        nextDevices.push({ deviceId: parsed.deviceId, firstBoundAt: nowIso, lastSeenAt: nowIso });
      }
      const nextDoc = JSON.stringify({
        schema: 1,
        tokenHash: auth.tokenHash,
        maxDevices: effectiveMax,
        devices: nextDevices,
        lastUnbindAt: current.lastUnbindAt,
        unbindCount: current.unbindCount,
        updatedAt: nowIso,
      });
      const onlyIf = current.exists
        ? (current.etag ? { etagMatches: current.etag } : undefined)
        : { etagDoesNotMatch: "*" };
      let written;
      try {
        written = await effectiveUpdateStore.put(current.bindingKey, new TextEncoder().encode(nextDoc), {
          httpMetadata: { contentType: "application/json; charset=utf-8" },
          ...(onlyIf ? { onlyIf } : {}),
        });
      } catch {
        throw new RelayError("supporter_binding", 503, "storage");
      }
      if (written !== null) {
        finalDevices = nextDevices;
        break;
      }
    }
    if (!finalDevices) return error(503, "contention", { "Cache-Control": "no-store" });
    const lease = await signSupporterLease(leaseKey, {
      v: 1,
      app: SPONSOR_APP_ID,
      token_hash: auth.tokenHash,
      device_id: parsed.deviceId,
      tier: auth.tier,
      max_dev: effectiveMax,
      used_dev: finalDevices.length,
      bound_at: nowIso,
      key_id: SUPPORTER_LEASE_KEY_ID,
    });
    const offline2fa = await deriveOffline2fa(auth.tokenHash, auth.tier);
    const respBody = {
      schema: 1,
      lease,
      usedDevices: finalDevices.length,
      maxDevices: effectiveMax,
      alreadyBound,
    };
    if (offline2fa) respBody.offline2fa = offline2fa;
    return json(200, respBody, { "Cache-Control": "no-store" });
  }

  async function handleSupporterDeactivate(request, info) {
    if (request.method !== "POST") return error(405, "invalid", { Allow: "POST", "Cache-Control": "no-store" });
    if (!effectiveUpdateStore || typeof effectiveUpdateStore.get !== "function" || typeof effectiveUpdateStore.put !== "function") {
      return error(503, "lease_unavailable", { "Cache-Control": "no-store" });
    }
    const addrKey = await hashAddress(info);
    const at = now();
    const ipRes = reserveSupporterDeactivateIp(addrKey, at);
    if (ipRes.retry) return error(429, "rate_limited", { "Retry-After": String(ipRes.retry), "Cache-Control": "no-store" });
    const parsed = await readSupporterActivationPayload(request);
    if (parsed.failure) { ipRes.release(); return parsed.failure; }
    const auth = await verifySupporterToken(parsed.token, { requireDirectTier: false });
    if (!auth.ok) {
      return error(auth.status, auth.code, { "Cache-Control": "no-store" });
    }
    const tokRes = reserveSupporterDeactivateToken(auth.tokenHash, at);
    if (tokRes.retry) return error(429, "rate_limited", { "Retry-After": String(tokRes.retry), "Cache-Control": "no-store" });
    const effectiveMax = auth.maxDevices > 0 ? auth.maxDevices : (auth.tier === "founder" ? 5 : 3);
    const cooldownMs = normalizedUnbindCooldownDays * DAY;
    const nowIso = new Date(at).toISOString();
    for (let attempt = 0; attempt < SUPPORTER_BINDING_CAS_RETRIES; attempt++) {
      const current = await readSupporterBinding(auth.tokenHash);
      if (!current.exists || !current.devices.some((d) => d.deviceId === parsed.deviceId)) {
        return json(200, { schema: 1, unbound: false, usedDevices: current.devices.length, maxDevices: effectiveMax }, { "Cache-Control": "no-store" });
      }
      if (cooldownMs > 0 && current.lastUnbindAt) {
        const lastMs = Date.parse(current.lastUnbindAt);
        if (Number.isFinite(lastMs) && at - lastMs < cooldownMs) {
          const nextAvailableMs = lastMs + cooldownMs;
          const retryAfterDays = Math.max(1, Math.ceil((nextAvailableMs - at) / DAY));
          return json(403, {
            error: "unbind_cooldown",
            nextAvailableAt: new Date(nextAvailableMs).toISOString(),
            retryAfterDays,
          }, { "Cache-Control": "no-store" });
        }
      }
      const nextDevices = current.devices.filter((d) => d.deviceId !== parsed.deviceId);
      const nextDoc = JSON.stringify({
        schema: 1,
        tokenHash: auth.tokenHash,
        maxDevices: effectiveMax,
        devices: nextDevices,
        lastUnbindAt: nowIso,
        unbindCount: current.unbindCount + 1,
        updatedAt: nowIso,
      });
      const onlyIf = current.etag ? { etagMatches: current.etag } : undefined;
      let written;
      try {
        written = await effectiveUpdateStore.put(current.bindingKey, new TextEncoder().encode(nextDoc), {
          httpMetadata: { contentType: "application/json; charset=utf-8" },
          ...(onlyIf ? { onlyIf } : {}),
        });
      } catch {
        throw new RelayError("supporter_binding", 503, "storage");
      }
      if (written !== null) {
        return json(200, { schema: 1, unbound: true, usedDevices: nextDevices.length, maxDevices: effectiveMax }, { "Cache-Control": "no-store" });
      }
    }
    return error(503, "contention", { "Cache-Control": "no-store" });
  }

  async function readBoundedJsonObject(request, expectedFields, maxBytes = SUPPORTER_ACTIVATION_MAX_BODY_BYTES) {
    const length = request.headers.get("content-length");
    if (length !== null) {
      if (!/^\d+$/.test(length)) return { failure: error(400, "invalid", { "Cache-Control": "no-store" }) };
      if (Number(length) > maxBytes) {
        return { failure: error(413, "too_large", { "Cache-Control": "no-store" }) };
      }
    }
    const type = request.headers.get("content-type")?.split(";", 1)[0].trim().toLowerCase();
    if (type !== "application/json" || !request.body) {
      return { failure: error(400, "invalid", { "Cache-Control": "no-store" }) };
    }
    const reader = request.body.getReader();
    const chunks = [];
    let size = 0;
    let payload;
    try {
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        size += value.byteLength;
        if (size > maxBytes) {
          void reader.cancel().catch(() => {});
          return { failure: error(413, "too_large", { "Cache-Control": "no-store" }) };
        }
        chunks.push(value);
      }
      const bytes = new Uint8Array(size);
      let offset = 0;
      for (const chunk of chunks) { bytes.set(chunk, offset); offset += chunk.byteLength; }
      payload = JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(bytes));
    } catch {
      return { failure: error(400, "invalid", { "Cache-Control": "no-store" }) };
    } finally {
      reader.releaseLock();
    }
    if (!payload || typeof payload !== "object" || Array.isArray(payload)
        || Object.keys(payload).length !== expectedFields.length
        || !expectedFields.every((k) => Object.hasOwn(payload, k))) {
      return { failure: error(400, "invalid", { "Cache-Control": "no-store" }) };
    }
    return { payload };
  }

  async function handleSupporterQqJoinCode(request, info, context = {}) {
    if (request.method !== "POST") return error(405, "invalid", { Allow: "POST", "Cache-Control": "no-store" });
    const store = context?.qqVipStore || qqVipStore;
    if (!store || typeof store.issueJoinCode !== "function") {
      return error(503, "qq_vip_unavailable", { "Cache-Control": "no-store" });
    }
    const addrKey = await hashAddress(info);
    const at = now();
    const ipRes = reserveQqVipIssueIp(addrKey, at);
    if (ipRes.retry) return error(429, "rate_limited", { "Retry-After": String(ipRes.retry), "Cache-Control": "no-store" });

    const { payload, failure } = await readBoundedJsonObject(request, ["schema", "token", "deviceId", "qqNumber"]);
    if (failure) { ipRes.release(); return failure; }
    if (payload.schema !== 1 || typeof payload.token !== "string" || typeof payload.deviceId !== "string" || typeof payload.qqNumber !== "string") {
      ipRes.release();
      return error(400, "invalid", { "Cache-Control": "no-store" });
    }
    const qqNumber = payload.qqNumber.trim();
    if (!QQ_NUMBER_RE.test(qqNumber)) {
      ipRes.release();
      return error(400, "invalid_qq", { "Cache-Control": "no-store" });
    }
    const auth = await verifySupporterToken(payload.token, { requireDirectTier: false });
    if (!auth.ok) {
      return error(auth.status, auth.code, { "Cache-Control": "no-store" });
    }
    const tokRes = reserveQqVipIssueToken(auth.tokenHash, at);
    if (tokRes.retry) return error(429, "rate_limited", { "Retry-After": String(tokRes.retry), "Cache-Control": "no-store" });

    if (auth.maxDevices > 0) {
      const deviceId = payload.deviceId.trim().toLowerCase();
      if (!DEVICE_ID_RE.test(deviceId)) {
        return error(403, "device_not_bound", { "Cache-Control": "no-store" });
      }
      const binding = await readSupporterBinding(auth.tokenHash);
      if (!binding.exists || !binding.devices.some((d) => d.deviceId === deviceId)) {
        return error(403, "device_not_bound", { "Cache-Control": "no-store" });
      }
    }

    const entitlementId = resolveEntitlementId({ tokenId: auth.tokenId, tokenHash: auth.tokenHash });
    let result;
    try {
      result = await store.issueJoinCode({
        entitlementId,
        tokenHash: auth.tokenHash,
        qqNumber,
        nick: auth.nick,
        tier: auth.tier,
        ttlSeconds: normalizedQqVipCodeTtlSeconds,
      });
    } catch {
      throw new RelayError("qq_vip_issue", 503, "storage");
    }
    if (!result || !result.ok) {
      const st = Number.isInteger(result?.status) ? result.status : 503;
      const body = { error: result?.code || "qq_vip_unavailable" };
      if (result?.maskedQq) body.maskedQq = result.maskedQq;
      return json(st, body, { "Cache-Control": "no-store" });
    }
    const offline2fa = await deriveOffline2fa(auth.tokenHash, auth.tier);
    const respBody = {
      schema: 1,
      groupId: normalizedQqVipGroupId,
      groupName: normalizedQqVipGroupName,
      joinCode: result.joinCode,
      qqNumber: result.qqNumber,
      tier: result.tier,
      tierLabel: result.tierLabel,
      nick: result.nick,
      expiresAt: result.expiresAt,
      ttlSeconds: result.ttlSeconds,
      alreadyBound: Boolean(result.alreadyBound),
      reboundBeforeJoin: Boolean(result.reboundBeforeJoin),
    };
    if (offline2fa) respBody.offline2fa = offline2fa;
    return json(200, respBody, { "Cache-Control": "no-store" });
  }

  async function handleSupporterQqBotOp(request, op, context = {}) {
    if (request.method !== "POST") return error(405, "invalid", { Allow: "POST", "Cache-Control": "no-store" });
    if (!qqBotVerifySecret || qqBotVerifySecret.length < 16) {
      return error(404, "invalid", { "Cache-Control": "no-store" });
    }
    const authHdr = (request.headers.get("authorization") || "").trim();
    const match = /^Bearer\s+(\S+)$/i.exec(authHdr);
    if (!match || !await equalHash(match[1], qqBotVerifySecret)) {
      return error(403, "denied", { "Cache-Control": "no-store" });
    }
    const store = context?.qqVipStore || qqVipStore;
    if (!store) {
      return error(503, "qq_vip_unavailable", { "Cache-Control": "no-store" });
    }
    const fields = op === "release"
      ? ["schema", "groupId", "code", "qqNumber", "flag", "reason"]
      : ["schema", "groupId", "code", "qqNumber", "flag"];
    const { payload, failure } = await readBoundedJsonObject(request, fields, 2048);
    if (failure) return failure;
    if (payload.schema !== 1
        || String(payload.groupId || "").trim() !== normalizedQqVipGroupId
        || typeof payload.code !== "string"
        || typeof payload.qqNumber !== "string"
        || typeof payload.flag !== "string"
        || (op === "release" && typeof payload.reason !== "string")) {
      return error(400, "invalid", { "Cache-Control": "no-store" });
    }
    const code = payload.code.trim().toUpperCase();
    const qqNumber = payload.qqNumber.trim();
    const flag = payload.flag.trim();
    if (!QQ_JOIN_CODE_RE.test(code) || !QQ_NUMBER_RE.test(qqNumber) || !flag || flag.length > 128) {
      return error(400, "invalid", { "Cache-Control": "no-store" });
    }

    let result;
    try {
      if (op === "reserve") {
        result = await store.reserveJoinCode({
          code,
          qqNumber,
          flag,
          revokedHashes: {
            fullSet: Array.from(revokedHashes.fullSet),
            prefixSet: Array.from(revokedHashes.prefixSet),
          },
        });
      } else if (op === "commit") {
        result = await store.commitJoinCode({ code, qqNumber, flag });
      } else {
        result = await store.releaseJoinCode({ code, qqNumber, flag, reason: payload.reason });
      }
    } catch {
      throw new RelayError(`qq_vip_${op}`, 503, "storage");
    }
    if (!result || !result.ok) {
      const body = { error: result?.code || "qq_vip_unavailable" };
      if (Array.isArray(result?.candidates)) body.candidates = result.candidates;
      if (result?.maskedQq) body.maskedQq = result.maskedQq;
      return json(Number.isInteger(result?.status) ? result.status : 503, body, { "Cache-Control": "no-store" });
    }
    return json(200, result, { "Cache-Control": "no-store" });
  }

  async function handleSupporterQqBotAdmin(request, op, context = {}) {
    if (request.method !== "POST") return error(405, "invalid", { Allow: "POST", "Cache-Control": "no-store" });
    if (!qqBotVerifySecret || qqBotVerifySecret.length < 16) {
      return error(404, "invalid", { "Cache-Control": "no-store" });
    }
    const authHdr = (request.headers.get("authorization") || "").trim();
    const match = /^Bearer\s+(\S+)$/i.exec(authHdr);
    if (!match || !await equalHash(match[1], qqBotVerifySecret)) {
      return error(403, "denied", { "Cache-Control": "no-store" });
    }
    const store = context?.qqVipStore || qqVipStore;
    if (!store) {
      return error(503, "qq_vip_unavailable", { "Cache-Control": "no-store" });
    }
    const fields = op === "lookup"
      ? ["schema", "groupId", "query"]
      : op === "rebind"
        ? ["schema", "groupId", "entitlementId", "oldQqNumber", "newQqNumber"]
        : ["schema", "groupId", "entitlementId", "qqNumber", "reason"];
    const { payload, failure } = await readBoundedJsonObject(request, fields, 2048);
    if (failure) return failure;
    if (payload.schema !== 1 || String(payload.groupId || "").trim() !== normalizedQqVipGroupId) {
      return error(400, "invalid", { "Cache-Control": "no-store" });
    }

    let result;
    try {
      if (op === "lookup") {
        if (typeof payload.query !== "string" || !payload.query.trim()) {
          return error(400, "invalid", { "Cache-Control": "no-store" });
        }
        result = await store.adminLookup({ query: payload.query });
      } else if (op === "rebind") {
        if (typeof payload.entitlementId !== "string" || typeof payload.oldQqNumber !== "string" || typeof payload.newQqNumber !== "string") {
          return error(400, "invalid", { "Cache-Control": "no-store" });
        }
        if (!payload.entitlementId.trim() && !payload.oldQqNumber.trim()) {
          return error(400, "invalid", { "Cache-Control": "no-store" });
        }
        result = await store.adminRebind({
          entitlementId: payload.entitlementId,
          oldQqNumber: payload.oldQqNumber,
          newQqNumber: payload.newQqNumber,
        });
      } else {
        if (typeof payload.entitlementId !== "string" || typeof payload.qqNumber !== "string" || typeof payload.reason !== "string") {
          return error(400, "invalid", { "Cache-Control": "no-store" });
        }
        if (!payload.entitlementId.trim() && !payload.qqNumber.trim()) {
          return error(400, "invalid", { "Cache-Control": "no-store" });
        }
        result = await store.adminRevoke({
          entitlementId: payload.entitlementId,
          qqNumber: payload.qqNumber,
          reason: payload.reason,
        });
      }
    } catch {
      throw new RelayError(`qq_vip_admin_${op}`, 503, "storage");
    }
    if (!result || !result.ok) {
      const body = { error: result?.code || "qq_vip_unavailable" };
      if (Array.isArray(result?.candidates)) body.candidates = result.candidates;
      if (result?.maskedQq) body.maskedQq = result.maskedQq;
      return json(Number.isInteger(result?.status) ? result.status : 503, body, { "Cache-Control": "no-store" });
    }
    let publicResult = result;
    if (op === "revoke") {
      const internalTokenHash = typeof result.tokenHash === "string" ? result.tokenHash.trim().toLowerCase() : "";
      publicResult = { ...result };
      delete publicResult.tokenHash;
      if (/^[0-9a-f]{64}$/.test(internalTokenHash) && effectiveUpdateStore && typeof effectiveUpdateStore.put === "function") {
        await writeDynamicRevocation(internalTokenHash, {
          entitlementId: publicResult.entitlementId,
          offlineTag: publicResult.offlineTag || "",
          revokedAt: publicResult.revokedAt || new Date(now()).toISOString(),
          reason: payload.reason,
        });
        publicResult.dynamicRevoked = true;
      } else {
        publicResult.dynamicRevoked = false;
      }
    }
    if ((op === "revoke" || op === "rebind") && normalizedQqBotWebhookUrl && normalizedQqBotWebhookSecret) {
      const targetPath = op === "revoke" ? "/myfinder-vip/v1/offline-2fa/revoke" : "/myfinder-vip/v1/offline-2fa/unbind";
      const hookBody = op === "revoke"
        ? (publicResult.offlineTag ? { schema: 1, tag: publicResult.offlineTag, reason: "worker_admin_revoke" } : null)
        : ((publicResult.offlineTag || publicResult.entitlementId)
          ? {
              schema: 1,
              ...(publicResult.offlineTag ? { tag: publicResult.offlineTag } : {}),
              ...(publicResult.entitlementId && /^[A-Za-z0-9:_-]{8,128}$/.test(publicResult.entitlementId) ? { entitlementHash: publicResult.entitlementId } : {}),
              reason: "worker_admin_rebind",
            }
          : null);
      if (hookBody) {
        const hookPromise = (async () => {
          try {
            const ctrl = typeof AbortController === "function" ? new AbortController() : null;
            const timer = ctrl ? setTimeout(() => ctrl.abort(), 8000) : null;
            try {
              await fetchImpl(`${normalizedQqBotWebhookUrl}${targetPath}`, {
                method: "POST",
                headers: {
                  Authorization: `Bearer ${normalizedQqBotWebhookSecret}`,
                  "Content-Type": "application/json",
                },
                body: JSON.stringify(hookBody),
                ...(ctrl ? { signal: ctrl.signal } : {}),
              });
            } finally {
              if (timer !== null) clearTimeout(timer);
            }
          } catch {
            // 异步通知失败不阻塞管理操作主响应。
          }
        })();
        scheduleBackground(context, hookPromise);
      }
    }
    return json(200, publicResult, { "Cache-Control": "no-store" });
  }

  async function handleSupporterQqBotOffline2faSync(request, context = {}) {
    if (request.method !== "POST") return error(405, "invalid", { Allow: "POST", "Cache-Control": "no-store" });
    if (!qqBotVerifySecret || qqBotVerifySecret.length < 16) {
      return error(404, "invalid", { "Cache-Control": "no-store" });
    }
    const authHdr = (request.headers.get("authorization") || "").trim();
    const match = /^Bearer\s+(\S+)$/i.exec(authHdr);
    if (!match || !await equalHash(match[1], qqBotVerifySecret)) {
      return error(403, "denied", { "Cache-Control": "no-store" });
    }
    const store = context?.qqVipStore || qqVipStore;
    if (!store || typeof store.offline2faSync !== "function") {
      return error(503, "qq_vip_unavailable", { "Cache-Control": "no-store" });
    }
    const { payload, failure } = await readBoundedJsonObject(request, ["schema", "groupId", "tag", "qqNumber", "tier", "slot", "eventKey"], 2048);
    if (failure) return failure;
    if (payload.schema !== 1
        || String(payload.groupId || "").trim() !== normalizedQqVipGroupId
        || typeof payload.tag !== "string"
        || typeof payload.qqNumber !== "string"
        || typeof payload.tier !== "string"
        || typeof payload.eventKey !== "string"
        || !Number.isSafeInteger(payload.slot)
        || payload.slot <= 0) {
      return error(400, "invalid", { "Cache-Control": "no-store" });
    }
    let result;
    try {
      result = await store.offline2faSync({
        tag: payload.tag.trim().toUpperCase(),
        qqNumber: payload.qqNumber.trim(),
        tier: payload.tier.trim().toLowerCase(),
        slot: payload.slot,
        eventKey: payload.eventKey.trim(),
        revokedHashes: {
          fullSet: Array.from(revokedHashes.fullSet),
          prefixSet: Array.from(revokedHashes.prefixSet),
        },
      });
    } catch {
      throw new RelayError("qq_vip_offline_2fa_sync", 503, "storage");
    }
    if (!result || !result.ok) {
      const body = { error: result?.code || "qq_vip_unavailable" };
      if (result?.maskedQq) body.maskedQq = result.maskedQq;
      return json(Number.isInteger(result?.status) ? result.status : 503, body, { "Cache-Control": "no-store" });
    }
    return json(200, result, { "Cache-Control": "no-store" });
  }

  async function handleSupporterQqBotMemberStatus(request, context = {}) {
    if (request.method !== "POST") return error(405, "invalid", { Allow: "POST", "Cache-Control": "no-store" });
    if (!qqBotVerifySecret || qqBotVerifySecret.length < 16) {
      return error(404, "invalid", { "Cache-Control": "no-store" });
    }
    const authHdr = (request.headers.get("authorization") || "").trim();
    const match = /^Bearer\s+(\S+)$/i.exec(authHdr);
    if (!match || !await equalHash(match[1], qqBotVerifySecret)) {
      return error(403, "denied", { "Cache-Control": "no-store" });
    }
    const store = context?.qqVipStore || qqVipStore;
    if (!store || typeof store.getMemberStatus !== "function") {
      return error(503, "qq_vip_unavailable", { "Cache-Control": "no-store" });
    }
    const { payload, failure } = await readBoundedJsonObject(request, ["schema", "groupId", "qqNumber"], 2048);
    if (failure) return failure;
    if (payload.schema !== 1
        || String(payload.groupId || "").trim() !== normalizedQqVipGroupId
        || typeof payload.qqNumber !== "string"
        || !QQ_NUMBER_RE.test(payload.qqNumber.trim())) {
      return error(400, "invalid", { "Cache-Control": "no-store" });
    }
    let result;
    try {
      result = await store.getMemberStatus({
        qqNumber: payload.qqNumber.trim(),
        revokedHashes: {
          fullSet: Array.from(revokedHashes.fullSet),
          prefixSet: Array.from(revokedHashes.prefixSet),
        },
      });
    } catch {
      throw new RelayError("qq_vip_member_status", 503, "storage");
    }
    if (!result || !result.ok) {
      return json(Number.isInteger(result?.status) ? result.status : 503, { error: result?.code || "qq_vip_unavailable" }, { "Cache-Control": "no-store" });
    }
    return json(200, result, { "Cache-Control": "no-store" });
  }

  async function handleSupporterClaimVaultPut(request) {
    if (request.method !== "POST") return error(405, "invalid", { Allow: "POST", "Cache-Control": "no-store" });
    if (!qqBotVerifySecret || qqBotVerifySecret.length < 16) {
      return error(404, "invalid", { "Cache-Control": "no-store" });
    }
    const authHdr = (request.headers.get("authorization") || "").trim();
    const match = /^Bearer\s+(\S+)$/i.exec(authHdr);
    if (!match || !await equalHash(match[1], qqBotVerifySecret)) {
      return error(403, "denied", { "Cache-Control": "no-store" });
    }
    if (!effectiveUpdateStore || typeof effectiveUpdateStore.put !== "function") {
      return error(503, "vault_unavailable", { "Cache-Control": "no-store" });
    }
    const { payload, failure } = await readBoundedJsonObject(request, ["schema", "number", "replyHash", "token", "tier", "nick"], 4096);
    if (failure) return failure;
    if (payload.schema !== 1
        || !positiveInteger(payload.number)
        || typeof payload.replyHash !== "string"
        || !/^[0-9a-f]{64}$/.test(payload.replyHash.trim().toLowerCase())
        || typeof payload.token !== "string"
        || typeof payload.tier !== "string"
        || typeof payload.nick !== "string") {
      return error(400, "invalid", { "Cache-Control": "no-store" });
    }
    const auth = await verifySupporterToken(payload.token, { requireDirectTier: false });
    if (!auth.ok) {
      return error(auth.status, auth.code, { "Cache-Control": "no-store" });
    }
    const vaultKey = `${SUPPORTER_CLAIM_VAULT_KEY_PREFIX}${payload.number}.json`;
    const record = JSON.stringify({
      schema: 1,
      number: payload.number,
      replyHash: payload.replyHash.trim().toLowerCase(),
      token: payload.token.replace(/\s+/g, ""),
      tier: auth.tier,
      nick: auth.nick,
      storedAt: new Date(now()).toISOString(),
    });
    try {
      await effectiveUpdateStore.put(vaultKey, new TextEncoder().encode(record), {
        httpMetadata: { contentType: "application/json; charset=utf-8" },
      });
    } catch {
      throw new RelayError("claim_vault_put", 503, "storage");
    }
    replyCache.delete(payload.number);
    return json(200, { ok: true, number: payload.number, tier: auth.tier }, { "Cache-Control": "no-store" });
  }

  async function handleSupporterClaimVaultFetch(request, info) {
    if (request.method !== "POST") return error(405, "invalid", { Allow: "POST", "Cache-Control": "no-store" });
    if (!effectiveUpdateStore || typeof effectiveUpdateStore.get !== "function") {
      return error(503, "vault_unavailable", { "Cache-Control": "no-store" });
    }
    const addrKey = await hashAddress(info);
    const ipRes = reserveClaimVaultFetchIp(addrKey, now());
    if (ipRes.retry) return error(429, "rate_limited", { "Retry-After": String(ipRes.retry), "Cache-Control": "no-store" });
    const { payload, failure } = await readBoundedJsonObject(request, ["schema", "number", "replyKey"], 1024);
    if (failure) { ipRes.release(); return failure; }
    if (payload.schema !== 1 || !positiveInteger(payload.number) || !validReplyKey(payload.replyKey)) {
      ipRes.release();
      return error(400, "invalid", { "Cache-Control": "no-store" });
    }
    const vaultKey = `${SUPPORTER_CLAIM_VAULT_KEY_PREFIX}${payload.number}.json`;
    let obj;
    try {
      obj = await effectiveUpdateStore.get(vaultKey);
    } catch {
      throw new RelayError("claim_vault_get", 503, "storage");
    }
    if (!obj) {
      return error(404, "not_found", { "Cache-Control": "no-store" });
    }
    let rec;
    try {
      rec = typeof obj.json === "function" ? await obj.json() : JSON.parse(await obj.text());
    } catch {
      return error(503, "vault_unavailable", { "Cache-Control": "no-store" });
    }
    if (!rec || typeof rec.replyHash !== "string" || typeof rec.token !== "string"
        || !await equalHash(rec.replyHash, await replyHash(payload.replyKey))) {
      return error(403, "denied", { "Cache-Control": "no-store" });
    }
    const auth = await verifySupporterToken(rec.token, { requireDirectTier: false });
    if (!auth.ok) {
      return error(auth.status, auth.code, { "Cache-Control": "no-store" });
    }
    const offline2fa = await deriveOffline2fa(auth.tokenHash, auth.tier);
    const respBody = {
      schema: 1,
      number: payload.number,
      token: rec.token,
      tier: auth.tier,
      nick: auth.nick,
    };
    if (offline2fa) respBody.offline2fa = offline2fa;
    return json(200, respBody, { "Cache-Control": "no-store" });
  }

  async function supplement(payload, info, requestUrl) {
    const key = await hashAddress(info);
    const attempt = reserveSupplementAttempt(key, now());
    if (attempt.retry) return limited(attempt.retry);
    const number = payload.number;
    // Serialize supplements for one issue, including duplicate and quota checks.
    const previous = supplementLocks.get(number) ?? Promise.resolve();
    let unlock;
    const current = new Promise((resolve) => { unlock = resolve; });
    supplementLocks.set(number, current);
    await previous;
    try {
      const { data: issue, status } = await githubJson("supplement_issue", issueURL(number), "GET", undefined, { allowMissing: true });
      if (!availableIssue(issue, "supplement_issue", status)) return error(403, "denied");
      if (issue.state !== "open" || issue.locked || issue.comments >= 100) return error(409, "closed");
      const marker = replyMarker(issue.body);
      if (!marker || !await equalHash(marker, await replyHash(payload.replyKey))) return error(403, "denied");
      const { comments } = await commentsFor(number, "supplement_comments");
      const marked = comments.filter((comment) => comment.user?.id === maintainerId && comment.body?.startsWith(SUPPLEMENT_PREFIX));
      const duplicate = marked.find((comment) => comment.body.startsWith(`${SUPPLEMENT_PREFIX}request=${payload.requestId} -->`));
      if (duplicate) return json(200, { number, commentId: commentId(duplicate, "supplement_comments"), duplicate: true });
      const at = now();
      const recent = new Map();
      for (const comment of marked) {
        const time = commentTime(comment.created_at, "supplement_comments");
        if (time > at - DAY) recent.set(commentId(comment, "supplement_comments"), time);
      }
      if (recent.size >= 6) return limited(Math.max(1, Math.ceil((Math.min(...recent.values()) + DAY - at) / 1000)));
      const address = reserveSupplementAddress(key, now());
      if (address.retry) return limited(address.retry);
      const global = reserveSupplementGlobal("global", now());
      if (global.retry) { address.release(); return limited(global.retry); }
      const privateClaim = isPrivateClaimIssue(issue);
      if (privateClaim && (!effectiveUpdateStore || typeof effectiveUpdateStore.get !== "function" || typeof effectiveUpdateStore.put !== "function")) {
        return error(503, "vault_unavailable", { "Cache-Control": "no-store" });
      }
      const imageUpload = payload.images.length ? reserveImageUploadAddress(key, now()) : null;
      if (imageUpload?.retry) {
        address.release();
        global.release();
        return limited(imageUpload.retry);
      }
      let uploadedKeys = [];
      let uploadedPrivateKeys = [];
      try {
        let commentPayload;
        if (privateClaim) {
          const uploadedPriv = payload.images.length
            ? await uploadPrivateClaimImages(payload.images, at)
            : { keys: [], items: [] };
          uploadedPrivateKeys = uploadedPriv.keys;
          const intakeKey = `${SUPPORTER_CLAIM_INTAKE_KEY_PREFIX}${number}.json`;
          let existingRec = null;
          try {
            const obj = await effectiveUpdateStore.get(intakeKey);
            if (obj) existingRec = typeof obj.json === "function" ? await obj.json() : JSON.parse(await obj.text());
          } catch {
            throw new RelayError("claim_intake_get", 502, "storage");
          }
          const baseRec = existingRec && typeof existingRec === "object"
            ? existingRec
            : {
                schema: 1,
                number,
                claim: extractClaimCode(issue.title) || extractClaimCode(issue.body),
                appVersion: payload.appVersion,
                description: "",
                images: [],
                createdAt: new Date(at).toISOString(),
                supplements: [],
              };
          const supplements = Array.isArray(baseRec.supplements) ? [...baseRec.supplements] : [];
          if (!supplements.some((s) => s && s.requestId === payload.requestId)) {
            supplements.push({
              requestId: payload.requestId,
              appVersion: payload.appVersion,
              description: redactSecrets(payload.description),
              images: uploadedPriv.items,
              createdAt: new Date(at).toISOString(),
            });
          }
          baseRec.supplements = supplements;
          await effectiveUpdateStore.put(intakeKey, new TextEncoder().encode(JSON.stringify(baseRec)), {
            httpMetadata: { contentType: "application/json; charset=utf-8", cacheControl: "no-store" },
          });
          commentPayload = privateClaimSupplementContent(payload, uploadedPriv.items.length);
        } else {
          const uploaded = payload.images.length
            ? await uploadImages(payload.images, publicImageOrigin(), at)
            : { keys: [], urls: [] };
          uploadedKeys = uploaded.keys;
          commentPayload = supplementContent(payload, uploaded.urls);
        }
        const { data: comment, status: createdStatus } = await githubJson(
          "supplement_create", issueURL(number) + "/comments", "POST", commentPayload,
        );
        const id = commentId(comment, "supplement_create", createdStatus);
        replyCache.delete(number);
        return json(201, { number, commentId: id, duplicate: false });
      } catch (failure) {
        // Network/timeouts, 5xx and malformed successful responses may have created
        // a comment. Keep their reservations; a retry can discover the requestId.
        if (failure instanceof RelayError && (
          failure.stage === "image_quota"
          || failure.stage === "image_upload"
          || isDefiniteGithubRejection(failure)
        )) {
          address.release();
          global.release();
          imageUpload?.release();
          await deleteImages(uploadedKeys);
          await deletePrivateClaimImages(uploadedPrivateKeys);
        }
        throw failure;
      }
    } finally {
      unlock();
      if (supplementLocks.get(number) === current) supplementLocks.delete(number);
    }
  }

  async function handleAdminImagePurge(request, context = {}) {
    if (request.method !== "POST") return error(405, "invalid", { Allow: "POST", "Cache-Control": "no-store" });
    if (!qqBotVerifySecret || qqBotVerifySecret.length < 16) {
      return error(404, "invalid", { "Cache-Control": "no-store" });
    }
    const authHdr = (request.headers.get("authorization") || "").trim();
    const match = /^Bearer\s+(\S+)$/i.exec(authHdr);
    if (!match || !await equalHash(match[1], qqBotVerifySecret)) {
      return error(403, "denied", { "Cache-Control": "no-store" });
    }
    let text;
    try {
      text = await request.text();
    } catch {
      return error(400, "invalid", { "Cache-Control": "no-store" });
    }
    if (text.length > 8192) return error(413, "too_large", { "Cache-Control": "no-store" });
    let body;
    try {
      body = JSON.parse(text);
    } catch {
      return error(400, "invalid", { "Cache-Control": "no-store" });
    }
    if (!body || typeof body !== "object" || !Array.isArray(body.paths) || body.paths.length < 1 || body.paths.length > 20) {
      return error(400, "invalid", { "Cache-Control": "no-store" });
    }
    const normalized = [];
    for (const raw of body.paths) {
      if (typeof raw !== "string") return error(400, "invalid", { "Cache-Control": "no-store" });
      let suffix = raw.trim();
      if (suffix.startsWith("/images/v1/")) suffix = suffix.slice("/images/v1/".length);
      else if (suffix.startsWith("images/v1/")) suffix = suffix.slice("images/v1/".length);
      else if (suffix.startsWith("/img/v1/")) suffix = suffix.slice("/img/v1/".length);
      else if (suffix.startsWith("img/v1/")) suffix = suffix.slice("img/v1/".length);
      const pathMatch = IMAGE_PATH_PATTERN.exec(suffix);
      if (!pathMatch || pathMatch[0] !== suffix) {
        return error(400, "invalid", { "Cache-Control": "no-store" });
      }
      normalized.push(suffix);
    }
    const at = now();
    const purged = [];
    for (const suffix of normalized) {
      const r2Key = IMAGE_KEY_PREFIX + suffix;
      let r2Deleted = false;
      if (imageStore && typeof imageStore.delete === "function") {
        try {
          await imageStore.delete(r2Key);
          r2Deleted = true;
        } catch {
          r2Deleted = false;
        }
      }
      let memDeleted = false;
      const existing = imageMemCache.get(r2Key);
      if (existing) {
        imageMemCache.delete(r2Key);
        imageMemCacheBytes = Math.max(0, imageMemCacheBytes - existing.bytes.byteLength);
        memDeleted = true;
      }
      mem404Put(r2Key, at);
      let edgeDeleted = false;
      if (imageCache && typeof imageCache.delete === "function") {
        const cacheKey = new Request(`https://image-cache.internal${IMAGE_ROUTE_PREFIX}${suffix}`, { method: "GET" });
        try {
          edgeDeleted = Boolean(await imageCache.delete(cacheKey));
        } catch {
          edgeDeleted = false;
        }
      }
      purged.push({ path: suffix, r2Deleted, memDeleted, edgeDeleted });
    }
    return json(200, { ok: true, purged }, { "Cache-Control": "no-store" });
  }

  return async (request, info, context = {}) => {
    let isDevicePack = false;
    let isImageRoute = false;
    let isUpdateManifest = false;
    try {
      const path = new URL(request.url).pathname;
      if (path.startsWith(DEVICE_PACK_PREFIX)) {
        isDevicePack = true;
        // pathname stays encoded: never decode or reinterpret the filename.
        return devicePackResponse(await devicePack(request, info, path.slice(DEVICE_PACK_PREFIX.length)), request.method);
      }
      if (path.startsWith(SPONSOR_UPDATE_PREFIX)) {
        isUpdateManifest = true;
        // pathname stays encoded: never decode or reinterpret version/filename.
        return await serveSponsorPackage(request, info, path.slice(SPONSOR_UPDATE_PREFIX.length));
      }
      if (path.startsWith(UPDATE_MANIFEST_PREFIX)) {
        isUpdateManifest = true;
        // pathname stays encoded: never decode or reinterpret the manifest filename.
        return await serveUpdateManifest(request, info, path.slice(UPDATE_MANIFEST_PREFIX.length), context);
      }
      if (path.startsWith(IMAGE_ROUTE_PREFIX)) {
        isImageRoute = true;
        // pathname stays encoded: never decode or reinterpret the storage path.
        return await serveImage(request, info, path.slice(IMAGE_ROUTE_PREFIX.length), context);
      }
      if (path === SUPPORTER_ACTIVATE_PATH) {
        return await handleSupporterActivate(request, info);
      }
      if (path === SUPPORTER_DEACTIVATE_PATH) {
        return await handleSupporterDeactivate(request, info);
      }
      if (path === SUPPORTER_QQ_JOIN_CODE_PATH) {
        return await handleSupporterQqJoinCode(request, info, context);
      }
      if (path === SUPPORTER_QQ_BOT_RESERVE_PATH) {
        return await handleSupporterQqBotOp(request, "reserve", context);
      }
      if (path === SUPPORTER_QQ_BOT_COMMIT_PATH) {
        return await handleSupporterQqBotOp(request, "commit", context);
      }
      if (path === SUPPORTER_QQ_BOT_RELEASE_PATH) {
        return await handleSupporterQqBotOp(request, "release", context);
      }
      if (path === SUPPORTER_QQ_BOT_MEMBER_STATUS_PATH) {
        return await handleSupporterQqBotMemberStatus(request, context);
      }
      if (path === SUPPORTER_QQ_BOT_OFFLINE_2FA_SYNC_PATH) {
        return await handleSupporterQqBotOffline2faSync(request, context);
      }
      if (path === SUPPORTER_QQ_BOT_ADMIN_LOOKUP_PATH) {
        return await handleSupporterQqBotAdmin(request, "lookup", context);
      }
      if (path === SUPPORTER_QQ_BOT_ADMIN_REBIND_PATH) {
        return await handleSupporterQqBotAdmin(request, "rebind", context);
      }
      if (path === SUPPORTER_QQ_BOT_ADMIN_REVOKED_PATH) {
        return await handleSupporterQqBotAdmin(request, "revoke", context);
      }
      if (path === SUPPORTER_CLAIM_VAULT_PUT_PATH) {
        return await handleSupporterClaimVaultPut(request);
      }
      if (path === SUPPORTER_CLAIM_VAULT_FETCH_PATH) {
        return await handleSupporterClaimVaultFetch(request, info);
      }
      if (path === SUPPORTER_ADMIN_IMAGE_PURGE_PATH) {
        return await handleAdminImagePurge(request, context);
      }
      if (path.startsWith(SUPPORTER_CLAIM_INTAKE_PREFIX)) {
        const imgMatch = SUPPORTER_CLAIM_INTAKE_IMG_RE.exec(path);
        if (imgMatch) {
          return await handleSupporterClaimIntakeImage(request, imgMatch[1], imgMatch[2]);
        }
        const getMatch = SUPPORTER_CLAIM_INTAKE_GET_RE.exec(path);
        if (getMatch) {
          return await handleSupporterClaimIntakeGet(request, getMatch[1]);
        }
        return error(404, "invalid", { "Cache-Control": "no-store" });
      }
      if (path === "/health") {
        return request.method === "GET" ? json(200, { ok: true }) : error(405, "invalid", { Allow: "GET" });
      }
      if (path === "/feishu/webhook") {
        if (request.method !== "POST") return error(405, "invalid", { Allow: "POST" });
        if (!feishuWebhookSecret || feishuWebhookSecret.length < 16) return error(404, "invalid");
        const providedSecret = (request.headers.get("x-feishu-relay-secret") || "").trim();
        if (!providedSecret || !await equalHash(providedSecret, feishuWebhookSecret)) {
          return error(403, "denied");
        }
        if (disabled || typeof token !== "string" || !token) return error(503, "disabled");
        const pausedNow = pauseSeconds();
        if (pausedNow) return error(503, "unavailable", { "Retry-After": String(pausedNow) });
        let rawFeishu = null;
        const contentType = (request.headers.get("content-type") || "").toLowerCase();
        if (contentType.includes("multipart/form-data")) {
          const cloned = request.clone();
          try {
            const fd = await request.formData();
            rawFeishu = {};
            for (const [k, v] of fd.entries()) {
              if (typeof v === "string") rawFeishu[k] = v;
            }
          } catch {
            try {
              const rawMp = await cloned.text();
              if (rawMp.length > MAX_BODY_BYTES * 2) return error(413, "too_large");
              const rawCt = request.headers.get("content-type") || "";
              const bMatch = /boundary\s*=\s*(?:"([^"]+)"|([^;\s]+))/i.exec(rawCt);
              if (!bMatch) return error(400, "invalid");
              const delim = `--${bMatch[1] || bMatch[2]}`;
              const parts = rawMp.split(delim);
              rawFeishu = {};
              for (let i = 1; i < parts.length; i++) {
                let part = parts[i];
                if (part.startsWith("--")) break;
                part = part.replace(/^\r?\n/, "");
                const sepIdx = part.search(/\r?\n\r?\n/);
                if (sepIdx < 0) continue;
                const hdrBlock = part.slice(0, sepIdx);
                const sepLen = part.slice(sepIdx).startsWith("\r\n\r\n") ? 4 : 2;
                const valBlock = part.slice(sepIdx + sepLen).replace(/\r?\n$/, "");
                const nameMatch = /content-disposition:[^\r\n]*?\bname\s*=\s*(?:"([^"]+)"|([^;\r\n\s]+))/i.exec(hdrBlock);
                if (nameMatch) rawFeishu[nameMatch[1] || nameMatch[2]] = valBlock;
              }
            } catch {
              return error(400, "invalid");
            }
          }
        } else {
          let rawText = "";
          try {
            rawText = await request.text();
            if (rawText.length > MAX_BODY_BYTES * 2) return error(413, "too_large");
          } catch {
            return error(400, "invalid");
          }
          if (contentType.includes("application/x-www-form-urlencoded")) {
          const params = new URLSearchParams(rawText);
          rawFeishu = Object.fromEntries(params.entries());
        } else {
          try {
            const parsed = JSON.parse(rawText);
            if (parsed && typeof parsed === "object") {
              rawFeishu = (parsed.fields && typeof parsed.fields === "object")
                ? { ...parsed, ...parsed.fields }
                : parsed;
            }
          } catch {
            // Tolerate Feishu raw JSON templates containing unescaped multi-line diagnostics or quotes
            const params = new URLSearchParams(rawText);
            if (params.has("description") || params.has("category")) {
              rawFeishu = Object.fromEntries(params.entries());
            } else if (rawText.trim().length >= 5) {
              const recM = /"recordId"\s*:\s*"([A-Za-z0-9_-]{4,64})"/.exec(rawText);
              const catM = /"category"\s*:\s*"([^"\r\n]{1,32})"/.exec(rawText);
              const verM = /"appVersion"\s*:\s*"([^"\r\n]{1,32})"/.exec(rawText);
              const bodyStripped = rawText
                .replace(/^\s*\{\s*/, "")
                .replace(/\s*\}\s*$/, "")
                .replace(/"(?:recordId|category|appVersion)"\s*:\s*"[^"\r\n]*"\s*,?\s*/g, "")
                .replace(/"(?:description|diagnostics)"\s*:\s*"/g, "\n")
                .replace(/"\s*,?\s*$/gm, "")
                .trim();
              rawFeishu = {
                recordId: recM ? recM[1] : "",
                category: catM ? catM[1] : "device",
                appVersion: verM ? verM[1] : "",
                description: bodyStripped,
              };
            } else {
              return error(400, "invalid");
            }
          }
        }
        }
        if (!rawFeishu || typeof rawFeishu !== "object") return error(400, "invalid");
        if (rawFeishu && typeof rawFeishu.challenge === "string" && rawFeishu.type === "url_verification") {
          return json(200, { challenge: rawFeishu.challenge });
        }
        const rawRecordId = typeof rawFeishu?.recordId === "string" ? rawFeishu.recordId.trim().slice(0, 64) : "";
        const recordId = /^[A-Za-z0-9_-]{1,64}$/.test(rawRecordId) ? rawRecordId : "";
        if (recordId && feishuRecordSeen.has(recordId)) {
          return json(200, { duplicate: true, recordId });
        }
        const labelMap = { "设备不识别": "device", "电量或 DPI 不对": "battery", "界面或操作": "ui", "其他": "other" };
        let cat = typeof rawFeishu?.category === "string" ? rawFeishu.category.trim() : "device";
        if (!Object.hasOwn(CATEGORIES, cat)) {
          if (labelMap[cat]) cat = labelMap[cat];
          else if (cat.includes("电量") || cat.includes("DPI")) cat = "battery";
          else if (cat.includes("界面") || cat.includes("操作")) cat = "ui";
          else if (cat.includes("其他")) cat = "other";
          else cat = "device";
        }
        let desc = typeof rawFeishu?.description === "string" ? cleanText(rawFeishu.description).trim() : "";
        let diag = typeof rawFeishu?.diagnostics === "string" && rawFeishu.diagnostics.trim() ? cleanText(rawFeishu.diagnostics).trim() : null;
        let ver = typeof rawFeishu?.appVersion === "string" ? rawFeishu.appVersion.trim() : "";
        if (desc === "__feishu_ping__") {
          return json(200, { ok: true, dryRun: true, category: cat, appVersion: ver || "1.4.2", recordId });
        }
        // Auto-split if user pasted the entire client clipboard report into description or diagnostics
        const combined = desc + (diag ? "\n\n" + diag : "");
        const diagMarker = /(?:^|\n)(MyFinder Device Battery (\d+\.\d+\.\d+(?:-[0-9A-Za-z.]+)?)[\s\S]*)$/.exec(combined);
        if (diagMarker) {
          if (!ver) ver = diagMarker[2];
          diag = diagMarker[1].trim();
          const before = combined.slice(0, diagMarker.index).trim();
          const parsedBody = before.replace(/^类型：[^\n]+\n+/, "").replace(/^描述：\n*/, "").trim();
          if (parsedBody.length >= 2) desc = parsedBody;
        }
        if (!/^\d+\.\d+\.\d+(-[0-9A-Za-z.]+)?$/.test(ver) || ver.length > 32) ver = "1.4.2";
        if (characters(desc).length < 2) return error(400, "invalid");
        desc = characters(desc).slice(0, 2000).join("");
        if (diag !== null) diag = characters(diag).slice(0, 20000).join("");

        const atNow = now();
        const counts = await Promise.allSettled([
          searchCount("search_hour", atNow - HOUR), searchCount("search_day", atNow - DAY),
        ]);
        const failedSearch = counts.find((c) => c.status === "rejected");
        if (failedSearch) throw failedSearch.reason;
        if (counts[0].value >= normalizedGlobalHourLimit) return limited(3600);
        if (counts[1].value >= normalizedGlobalDayLimit) return limited(86400);

        const content = issueContent({ category: cat, description: redactSecrets(desc), diagnostics: diag === null ? null : redactSecrets(diag), appVersion: ver }, []);
        if (recordId) content.body += `\n\n<!-- myfinder-feishu:v1 record=${recordId} -->`;
        const { data: createdIssue, status: cStatus } = await githubJson("create", `https://api.github.com/repos/${repo}/issues`, "POST", content);
        if (!Number.isSafeInteger(createdIssue?.number) || createdIssue.number < 1) {
          throw new RelayError("create", cStatus, "bad_body");
        }
        if (recordId) {
          feishuRecordSeen.add(recordId);
          if (feishuRecordSeen.size > 2000) feishuRecordSeen.delete(feishuRecordSeen.values().next().value);
        }
        return json(201, { number: createdIssue.number, url: `https://github.com/${repo}/issues/${createdIssue.number}` });
      }
      const allowedPostRoutes = [
        "/feedback",
        "/feedback/with-images",
        "/feedback/replies",
        "/feedback/supplement",
        "/feedback/supplement/with-images",
      ];
      if (!allowedPostRoutes.includes(path)) return error(404, "invalid");
      if (request.method !== "POST") return error(405, "invalid", { Allow: "POST" });

      const { payload, failure } = await readPayload(request, path);
      if (failure) return failure;
      if (path === "/feedback/replies") {
        const paused = pauseSeconds();
        if (paused) return error(503, "unavailable", { "Retry-After": String(paused) });
        return await replies(payload, info);
      }
      if (disabled || typeof token !== "string" || !token) return error(503, "disabled");
      const isPrivateClaim = isSupporterClaimDescription(payload.description);
      if (isPrivateClaim && (!effectiveUpdateStore || typeof effectiveUpdateStore.put !== "function")) {
        return error(503, "vault_unavailable", { "Cache-Control": "no-store" });
      }
      if (!isPrivateClaim && payload.images.length && (imagesDisabled || !imageStore || typeof imageStore.put !== "function")) {
        return error(503, "images_unavailable");
      }
      const paused = pauseSeconds();
      if (paused) return error(503, "unavailable", { "Retry-After": String(paused) });
      if (path === "/feedback/supplement" || path === "/feedback/supplement/with-images") {
        return await supplement(payload, info, request.url);
      }

      const key = await hashAddress(info);
      const at = now();
      const { entry, retry } = reserve(key, at);
      if (!entry) return limited(retry);
      const imageUpload = payload.images.length ? reserveImageUploadAddress(key, at) : null;
      if (imageUpload?.retry) {
        entry.pending--;
        if (!entry.pending && !entry.successes.length) addresses.delete(key);
        return limited(imageUpload.retry);
      }
      let uploadedKeys = [];
      let uploadedPrivateKeys = [];
      try {
        // Both searches must succeed; an upstream error must never open the gate.
        const counts = await Promise.allSettled([
          searchCount("search_hour", at - HOUR), searchCount("search_day", at - DAY),
        ]);
        // Prefer the hour search when both fail, regardless of completion order.
        const failed = counts.find((count) => count.status === "rejected");
        if (failed) throw failed.reason;
        if (counts[0].value >= normalizedGlobalHourLimit) {
          imageUpload?.release();
          return limited(3600);
        }
        if (counts[1].value >= normalizedGlobalDayLimit) {
          imageUpload?.release();
          return limited(86400);
        }

        let content;
        let claimCode = "";
        let privateImageItems = [];
        if (isPrivateClaim) {
          claimCode = extractClaimCode(payload.description);
          const uploadedPriv = payload.images.length
            ? await uploadPrivateClaimImages(payload.images, at)
            : { keys: [], items: [] };
          uploadedPrivateKeys = uploadedPriv.keys;
          privateImageItems = uploadedPriv.items;
          const isUpgrade = isSupporterUpgradeDescription(payload.description);
          content = privateClaimIssueContent(payload, claimCode, privateImageItems.length, isUpgrade);
        } else {
          const uploaded = payload.images.length
            ? await uploadImages(payload.images, publicImageOrigin(), at)
            : { keys: [], urls: [] };
          uploadedKeys = uploaded.keys;
          content = issueContent(payload, uploaded.urls);
        }
        if (payload.schema === 2) {
          content.body += `\n\n${REPLY_NOTICE}\n<!-- myfinder-reply:v1 sha256=${await replyHash(payload.replyKey)} -->`;
        }
        const { data: issue, status } = await githubJson("create", `https://api.github.com/repos/${repo}/issues`, "POST", content);
        if (!Number.isSafeInteger(issue?.number) || issue.number < 1) {
          throw new RelayError("create", status, "bad_body");
        }
        if (isPrivateClaim) {
          const intakeKey = `${SUPPORTER_CLAIM_INTAKE_KEY_PREFIX}${issue.number}.json`;
          const intakeBytes = new TextEncoder().encode(JSON.stringify({
            schema: 1,
            number: issue.number,
            claim: claimCode,
            appVersion: payload.appVersion,
            description: redactSecrets(payload.description),
            images: privateImageItems,
            createdAt: new Date(at).toISOString(),
            supplements: [],
          }));
          let stored = false;
          for (let attempt = 0; attempt < 2; attempt++) {
            try {
              await effectiveUpdateStore.put(intakeKey, intakeBytes, {
                httpMetadata: { contentType: "application/json; charset=utf-8", cacheControl: "no-store" },
              });
              stored = true;
              break;
            } catch {
              // Retry once before failing closed.
            }
          }
          if (!stored) {
            await deletePrivateClaimImages(uploadedPrivateKeys);
            throw new RelayError("claim_intake_put", 502, "storage");
          }
        }
        entry.successes.push(now());
        return json(201, { number: issue.number, url: `https://github.com/${repo}/issues/${issue.number}`,
          ...(payload.schema === 2 ? { replyAccess: true } : {}) });
      } catch (failure) {
        if (failure instanceof RelayError && (
          failure.stage === "image_quota"
          || failure.stage === "image_upload"
          || isDefiniteGithubRejection(failure)
        )) {
          imageUpload?.release();
        }
        if (isDefiniteGithubRejection(failure)) {
          await deleteImages(uploadedKeys);
          await deletePrivateClaimImages(uploadedPrivateKeys);
        }
        throw failure;
      } finally {
        entry.pending--;
        if (!entry.pending && !entry.successes.length) addresses.delete(key);
      }
    } catch (failure) {
      logFailure(failure);
      if (failure instanceof RelayError && failure.stage === "image_quota") {
        return error(503, "images_unavailable");
      }
      let paused = 0;
      try { if (!isDevicePack && !isImageRoute && !isUpdateManifest) paused = pauseSeconds(); } catch { /* Keep unexpected failures sanitized. */ }
      if (paused) return error(503, "unavailable", { "Retry-After": String(paused) });
      const response = error(502, "unavailable");
      if (isDevicePack || isImageRoute || isUpdateManifest) return devicePackResponse(response, request.method);
      return response;
    }
  };
}
