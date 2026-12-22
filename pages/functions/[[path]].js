const API_PREFIXES = [
  "/health",
  "/feedback",
  "/images/v1/",
  "/device-pack/v1/",
  "/update/v2/",
  "/supporter/v1/",
  "/feishu/",
];

function isRelayApiPath(pathname) {
  if (pathname === "/health" || pathname === "/feedback") return true;
  if (pathname.startsWith("/feedback/")) return true;
  if (pathname.startsWith("/images/v1/")) return true;
  if (pathname.startsWith("/device-pack/v1/")) return true;
  if (pathname.startsWith("/update/v2/")) return true;
  if (pathname.startsWith("/supporter/v1/")) return true;
  if (pathname.startsWith("/feishu/")) return true;
  return false;
}

export async function onRequest(context) {
  const url = new URL(context.request.url);
  if (isRelayApiPath(url.pathname)) {
    if (!context.env || !context.env.RELAY || typeof context.env.RELAY.fetch !== "function") {
      return new Response(JSON.stringify({ error: "unavailable" }), {
        status: 503,
        headers: { "Content-Type": "application/json; charset=utf-8" },
      });
    }
    return context.env.RELAY.fetch(context.request);
  }
  if (url.pathname === "/" || url.pathname === "/index.html") {
    const res = await context.next();
    const headers = new Headers(res.headers);
    headers.set("X-Content-Type-Options", "nosniff");
    headers.set("X-Frame-Options", "DENY");
    headers.set("Referrer-Policy", "no-referrer");
    headers.set(
      "Content-Security-Policy",
      "default-src 'self'; style-src 'unsafe-inline'; script-src 'unsafe-inline'; img-src 'self' data: blob:; connect-src 'self'; frame-ancestors 'none'; base-uri 'self'",
    );
    return new Response(res.body, { status: res.status, headers });
  }
  return new Response(JSON.stringify({ error: "invalid" }), {
    status: 404,
    headers: { "Content-Type": "application/json; charset=utf-8", "X-Content-Type-Options": "nosniff" },
  });
}
