// Cloudflare Workers entry for the MyFinder feedback relay.
import { createHandler } from "./handler.js";

let handler = null;
let configKey = "";
let handlerToken;
let handlerLeaseJwk;
let handlerImageStore;
let handlerUpdateStore;

function parseEnvNonNegativeInt(raw) {
  if (raw === undefined || raw === null || raw === "") return undefined;
  const text = String(raw).trim();
  if (!/^\d+$/.test(text)) return 0; // Fail closed on malformed limit overrides.
  const value = Number(text);
  return Number.isSafeInteger(value) ? value : 0;
}

export default {
  async fetch(request, env, ctx) {
    const token = typeof env.FEEDBACK_GITHUB_TOKEN === "string" ? env.FEEDBACK_GITHUB_TOKEN.trim() : undefined;
    const feishuWebhookSecret = typeof env.FEISHU_WEBHOOK_SECRET === "string" ? env.FEISHU_WEBHOOK_SECRET.trim() : undefined;
    const imageStore = env.FEEDBACK_IMAGES || null;
    const updateStore = env.UPDATE_MANIFESTS || imageStore;
    const imageBaseUrl = typeof env.FEEDBACK_PUBLIC_ORIGIN === "string" && env.FEEDBACK_PUBLIC_ORIGIN.trim()
      ? env.FEEDBACK_PUBLIC_ORIGIN.trim() : undefined;
    const imagesDisabled = env.FEEDBACK_IMAGES_DISABLED === "1";
    const addressCreateLimit = parseEnvNonNegativeInt(env.FEEDBACK_ADDRESS_HOUR_LIMIT);
    const globalHourLimit = parseEnvNonNegativeInt(env.FEEDBACK_GLOBAL_HOUR_LIMIT);
    const globalDayLimit = parseEnvNonNegativeInt(env.FEEDBACK_GLOBAL_DAY_LIMIT);
    const replyReadAddressLimit = parseEnvNonNegativeInt(env.FEEDBACK_REPLY_READ_HOUR_LIMIT);
    const imageUploadAddressLimit = parseEnvNonNegativeInt(env.FEEDBACK_IMAGE_UPLOAD_HOUR_LIMIT);
    const monthlyImageCountLimit = parseEnvNonNegativeInt(env.FEEDBACK_IMAGE_MONTHLY_MAX_COUNT);
    const monthlyImageBytesLimit = parseEnvNonNegativeInt(env.FEEDBACK_IMAGE_MONTHLY_MAX_BYTES);
    const imageOriginReadsPerMin = parseEnvNonNegativeInt(env.FEEDBACK_IMAGE_ORIGIN_READS_PER_MIN);
    const imageOriginReadsPerDay = parseEnvNonNegativeInt(env.FEEDBACK_IMAGE_ORIGIN_READS_PER_DAY);
    const supporterRevokedHashes = typeof env.SUPPORTER_REVOKED_HASHES === "string"
      ? env.SUPPORTER_REVOKED_HASHES.trim() : "";
    const supporterLeasePrivateJwk = typeof env.SUPPORTER_LEASE_PRIVATE_JWK === "string"
      ? env.SUPPORTER_LEASE_PRIVATE_JWK.trim() : "";
    const supporterUnbindCooldownDays = parseEnvNonNegativeInt(env.SUPPORTER_UNBIND_COOLDOWN_DAYS);
    const sponsorCoffeeHourLimit = parseEnvNonNegativeInt(env.SPONSOR_COFFEE_HOUR_LIMIT);
    const sponsorFounderHourLimit = parseEnvNonNegativeInt(env.SPONSOR_FOUNDER_HOUR_LIMIT);
    const sponsorAddressHourLimit = parseEnvNonNegativeInt(env.SPONSOR_ADDRESS_HOUR_LIMIT);
    const imageCache = typeof globalThis.caches !== "undefined" && globalThis.caches?.default
      ? globalThis.caches.default : null;
    const key = [
      token ? "t" : "-",
      feishuWebhookSecret ? "fs" : "-",
      env.FEEDBACK_REPO || "",
      env.FEEDBACK_DISABLED || "",
      imageStore ? "r2" : "-",
      env.UPDATE_MANIFESTS ? "um" : (imageStore ? "r2" : "-"),
      imageBaseUrl || "",
      imagesDisabled ? "1" : "0",
      addressCreateLimit ?? "",
      globalHourLimit ?? "",
      globalDayLimit ?? "",
      replyReadAddressLimit ?? "",
      imageUploadAddressLimit ?? "",
      monthlyImageCountLimit ?? "",
      monthlyImageBytesLimit ?? "",
      imageOriginReadsPerMin ?? "",
      imageOriginReadsPerDay ?? "",
      supporterRevokedHashes,
      supporterLeasePrivateJwk ? "lk" : "-",
      supporterUnbindCooldownDays ?? "",
      sponsorCoffeeHourLimit ?? "",
      sponsorFounderHourLimit ?? "",
      sponsorAddressHourLimit ?? "",
      imageCache ? "c" : "-",
    ].join("|");
    if (!handler || key !== configKey || token !== handlerToken || supporterLeasePrivateJwk !== handlerLeaseJwk || imageStore !== handlerImageStore || updateStore !== handlerUpdateStore) {
      handler = createHandler({
        token,
        repo: env.FEEDBACK_REPO || undefined,
        disabled: env.FEEDBACK_DISABLED === "1",
        feishuWebhookSecret,
        imageStore,
        imageBaseUrl,
        imagesDisabled,
        imageCache,
        updateStore,
        ...(addressCreateLimit === undefined ? {} : { addressCreateLimit }),
        ...(globalHourLimit === undefined ? {} : { globalHourLimit }),
        ...(globalDayLimit === undefined ? {} : { globalDayLimit }),
        ...(replyReadAddressLimit === undefined ? {} : { replyReadAddressLimit }),
        ...(imageUploadAddressLimit === undefined ? {} : { imageUploadAddressLimit }),
        ...(monthlyImageCountLimit === undefined ? {} : { monthlyImageCountLimit }),
        ...(monthlyImageBytesLimit === undefined ? {} : { monthlyImageBytesLimit }),
        ...(imageOriginReadsPerMin === undefined ? {} : { imageOriginReadsPerMin }),
        ...(imageOriginReadsPerDay === undefined ? {} : { imageOriginReadsPerDay }),
        ...(supporterRevokedHashes ? { supporterRevokedHashes } : {}),
        ...(supporterLeasePrivateJwk ? { supporterLeasePrivateJwk } : {}),
        ...(supporterUnbindCooldownDays === undefined ? {} : { supporterUnbindCooldownDays }),
        ...(sponsorCoffeeHourLimit === undefined ? {} : { sponsorCoffeeHourLimit }),
        ...(sponsorFounderHourLimit === undefined ? {} : { sponsorFounderHourLimit }),
        ...(sponsorAddressHourLimit === undefined ? {} : { sponsorAddressHourLimit }),
      });
      configKey = key;
      handlerToken = token;
      handlerLeaseJwk = supporterLeasePrivateJwk;
      handlerImageStore = imageStore;
      handlerUpdateStore = updateStore;
    }
    const waitUntil = ctx && typeof ctx.waitUntil === "function" ? (promise) => ctx.waitUntil(promise) : null;
    return handler(request, request.headers.get("CF-Connecting-IP") || undefined, { waitUntil });
  },
};
