const CSP = [
  "default-src 'self'",
  "script-src 'self'",
  "style-src 'self' https://fonts.googleapis.com",
  "font-src 'self' https://fonts.gstatic.com",
  "img-src 'self' data:",
  "connect-src 'self' ws: wss:",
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
  "strict-transport-security": "max-age=31536000; includeSubDomains",
  "cross-origin-opener-policy": "same-origin",
};

export function applySecurityHeaders(response: Response): Response {
  // WebSocket upgrades must be returned intact. Reconstructing a Response
  // drops `webSocket`, and the standard constructor rejects status 101.
  if (response.status === 101 || response.webSocket) {
    return response;
  }

  const headers = new Headers(response.headers);
  for (const [key, value] of Object.entries(SECURITY_HEADERS)) {
    headers.set(key, value);
  }
  return new Response(response.body, {
    status: response.status,
    statusText: response.statusText,
    headers,
  });
}

interface Bucket {
  count: number;
  resetAt: number;
}

const isolateBuckets = new Map<string, Bucket>();

export function isolateRateLimit(key: string, limit: number, windowMs: number, now = Date.now()): boolean {
  const current = isolateBuckets.get(key);
  if (!current || now >= current.resetAt) {
    isolateBuckets.set(key, { count: 1, resetAt: now + windowMs });
    if (isolateBuckets.size > 4000) {
      for (const [entryKey, bucket] of isolateBuckets) {
        if (now >= bucket.resetAt) isolateBuckets.delete(entryKey);
      }
    }
    return true;
  }
  if (current.count >= limit) return false;
  current.count += 1;
  return true;
}

export function clientIp(request: Request): string {
  return request.headers.get("cf-connecting-ip") || request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || "local";
}
