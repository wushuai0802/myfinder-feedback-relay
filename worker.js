// Cloudflare Workers entry for the MyFinder feedback relay.
// The request handling itself is unchanged: handler.js from wushuai0802/myfinder-feedback-relay.
import { createHandler } from "./handler.js";

let handler = null;
let configKey = "";
let handlerToken;
let handlerImageStore;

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
    const imageStore = env.FEEDBACK_IMAGES || null;
    const imageBaseUrl = typeof env.FEEDBACK_PUBLIC_ORIGIN === "string" && env.FEEDBACK_PUBLIC_ORIGIN.trim()
      ? env.FEEDBACK_PUBLIC_ORIGIN.trim() : undefined;
    const imagesDisabled = env.FEEDBACK_IMAGES_DISABLED === "1";
    const monthlyImageCountLimit = parseEnvNonNegativeInt(env.FEEDBACK_IMAGE_MONTHLY_MAX_COUNT);
    const monthlyImageBytesLimit = parseEnvNonNegativeInt(env.FEEDBACK_IMAGE_MONTHLY_MAX_BYTES);
    const imageOriginReadsPerMin = parseEnvNonNegativeInt(env.FEEDBACK_IMAGE_ORIGIN_READS_PER_MIN);
    const imageOriginReadsPerDay = parseEnvNonNegativeInt(env.FEEDBACK_IMAGE_ORIGIN_READS_PER_DAY);
    const imageCache = typeof globalThis.caches !== "undefined" && globalThis.caches?.default
      ? globalThis.caches.default : null;
    const key = [
      token ? "t" : "-",
      env.FEEDBACK_REPO || "",
      env.FEEDBACK_DISABLED || "",
      imageStore ? "r2" : "-",
      imageBaseUrl || "",
      imagesDisabled ? "1" : "0",
      monthlyImageCountLimit ?? "",
      monthlyImageBytesLimit ?? "",
      imageOriginReadsPerMin ?? "",
      imageOriginReadsPerDay ?? "",
      imageCache ? "c" : "-",
    ].join("|");
    // Cloudflare can keep this module alive when only the bindings change.
    if (!handler || key !== configKey || token !== handlerToken || imageStore !== handlerImageStore) {
      handler = createHandler({
        token,
        repo: env.FEEDBACK_REPO || undefined,
        disabled: env.FEEDBACK_DISABLED === "1",
        imageStore,
        imageBaseUrl,
        imagesDisabled,
        imageCache,
        ...(monthlyImageCountLimit === undefined ? {} : { monthlyImageCountLimit }),
        ...(monthlyImageBytesLimit === undefined ? {} : { monthlyImageBytesLimit }),
        ...(imageOriginReadsPerMin === undefined ? {} : { imageOriginReadsPerMin }),
        ...(imageOriginReadsPerDay === undefined ? {} : { imageOriginReadsPerDay }),
      });
      configKey = key;
      handlerToken = token;
      handlerImageStore = imageStore;
    }
    const waitUntil = ctx && typeof ctx.waitUntil === "function" ? (promise) => ctx.waitUntil(promise) : null;
    return handler(request, request.headers.get("CF-Connecting-IP") || undefined, { waitUntil });
  },
};
