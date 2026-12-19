const CSP = [
  "default-src 'self'",
  "script-src 'self'",
  "style-src 'self' https://fonts.googleapis.com",
  "font-src 'self' https://fonts.gstatic.com",
  "img-src 'self' data: blob:",
  "connect-src 'self'",
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'self'",
  "frame-ancestors 'none'",
  "upgrade-insecure-requests",
].join("; ");

export const SECURITY_HEADERS: Record<string, string> = {
  "content-security-policy": CSP,
  "x-content-type-options": "nosniff",
  "x-frame-options": "DENY",
  "referrer-policy": "strict-origin-when-cross-origin",
  "permissions-policy": "camera=(), microphone=(), geolocation=(), payment=(), usb=()",
  "strict-transport-security": "max-age=31536000; includeSubDomains; preload",
  "cross-origin-opener-policy": "same-origin",
  "cross-origin-resource-policy": "same-origin",
};

export const ALLOWED_BROWSER_ORIGINS = new Set([
  "https://maktoub.pages.dev",
  "https://saha-arcade.c5nwrfzn2m.workers.dev",
  "https://maktoub.rmz.gg",
]);

export function applySecurityHeaders(response: Response, request?: Request): Response {
  // WebSocket upgrades must be returned intact. Reconstructing a Response
  // drops `webSocket`, and the standard constructor rejects status 101.
  if (response.status === 101 || response.webSocket) {
    return response;
  }

  const headers = new Headers(response.headers);
  for (const [key, value] of Object.entries(SECURITY_HEADERS)) {
    headers.set(key, value);
  }

  if (request) {
    const url = new URL(request.url);
    if (url.pathname.startsWith("/api/") || url.pathname === "/admin" || url.pathname.startsWith("/admin/")) {
      headers.set("cache-control", "no-store, max-age=0");
      headers.set("x-robots-tag", "noindex, nofollow");
    }
    applyCors(headers, request);
  }

  return new Response(response.body, {
    status: response.status,
    statusText: response.statusText,
    headers,
  });
}

export function applyCors(headers: Headers, request: Request): void {
  const origin = request.headers.get("origin");
  if (!origin || !isAllowedBrowserOrigin(origin, new URL(request.url))) return;
  headers.set("access-control-allow-origin", origin);
  headers.set("access-control-allow-credentials", "true");
  headers.set("access-control-allow-headers", "content-type, authorization, x-admin-secret, x-delete-token, x-device-id, x-vip-token");
  headers.set("access-control-allow-methods", "GET, POST, DELETE, OPTIONS");
  headers.append("vary", "Origin");
}

interface Bucket {
  count: number;
  resetAt: number;
}

const isolateBuckets = new Map<string, Bucket>();

export function isolateRateLimit(key: string, limit: number, windowMs: number, now = Date.now()): { ok: boolean; retryAfter: number } {
  const current = isolateBuckets.get(key);
  if (!current || now >= current.resetAt) {
    isolateBuckets.set(key, { count: 1, resetAt: now + windowMs });
    if (isolateBuckets.size > 4000) {
      for (const [entryKey, bucket] of isolateBuckets) {
        if (now >= bucket.resetAt) isolateBuckets.delete(entryKey);
      }
    }
    return { ok: true, retryAfter: Math.ceil(windowMs / 1000) };
  }
  if (current.count >= limit) {
    return { ok: false, retryAfter: Math.max(1, Math.ceil((current.resetAt - now) / 1000)) };
  }
  current.count += 1;
  return { ok: true, retryAfter: Math.max(1, Math.ceil((current.resetAt - now) / 1000)) };
}

export function clientIp(request: Request): string {
  return request.headers.get("cf-connecting-ip") || request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || "local";
}

export function isLocalHostname(hostname: string): boolean {
  return hostname === "localhost" || hostname === "127.0.0.1" || hostname === "[::1]" || hostname === "saha.test";
}

export function isAllowedBrowserOrigin(origin: string, requestUrl: URL): boolean {
  if (origin === requestUrl.origin) return true;
  if (ALLOWED_BROWSER_ORIGINS.has(origin)) return true;
  try {
    const parsed = new URL(origin);
    return isLocalHostname(parsed.hostname) && (parsed.protocol === "http:" || parsed.protocol === "https:");
  } catch {
    return false;
  }
}

export function isWebhookPath(pathname: string): boolean {
  return pathname === "/api/webhooks/rmz" || pathname === "/api/store/webhook";
}

export function isStateChanging(method: string): boolean {
  return method === "POST" || method === "PUT" || method === "PATCH" || method === "DELETE";
}

export function csrfRejected(request: Request): boolean {
  const url = new URL(request.url);
  if (!url.pathname.startsWith("/api/") || !isStateChanging(request.method) || isWebhookPath(url.pathname)) return false;

  const origin = request.headers.get("origin");
  if (origin && isAllowedBrowserOrigin(origin, url)) return false;
  if (origin && !isAllowedBrowserOrigin(origin, url)) return true;

  const fetchSite = request.headers.get("sec-fetch-site")?.toLowerCase() ?? "";
  if (fetchSite === "cross-site") return true;
  return false;
}

export function isSafeHref(value: string): boolean {
  const trimmed = value.trim();
  if (!trimmed) return false;
  if (trimmed.startsWith("/") && !trimmed.startsWith("//")) return true;
  try {
    const url = new URL(trimmed);
    return url.protocol === "https:";
  } catch {
    return false;
  }
}
