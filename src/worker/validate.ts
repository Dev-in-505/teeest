const FORBIDDEN_KEYS = new Set(["__proto__", "prototype", "constructor"]);
const MAX_BODY_BYTES = 8_192;

export function isPlainObject(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

export function stripDangerousKeys(value: unknown, depth = 0): unknown {
  if (depth > 6) return null;
  if (Array.isArray(value)) return value.slice(0, 32).map((item) => stripDangerousKeys(item, depth + 1));
  if (!isPlainObject(value)) return value;
  const out: Record<string, unknown> = {};
  for (const [key, entry] of Object.entries(value)) {
    if (FORBIDDEN_KEYS.has(key)) continue;
    if (key.length > 64) continue;
    out[key] = stripDangerousKeys(entry, depth + 1);
  }
  return out;
}

export async function readJsonBody(request: Request): Promise<Record<string, unknown>> {
  const length = Number(request.headers.get("content-length") ?? "0");
  if (Number.isFinite(length) && length > MAX_BODY_BYTES) return {};
  const raw = await request.text();
  if (raw.length > MAX_BODY_BYTES) return {};
  try {
    const parsed = JSON.parse(raw) as unknown;
    const cleaned = stripDangerousKeys(parsed);
    return isPlainObject(cleaned) ? cleaned : {};
  } catch {
    return {};
  }
}

export function parseCookie(header: string | null, name: string): string | null {
  if (!header) return null;
  const parts = header.split(";");
  for (const part of parts) {
    const idx = part.indexOf("=");
    if (idx < 0) continue;
    const key = part.slice(0, idx).trim();
    if (key !== name) continue;
    return decodeURIComponent(part.slice(idx + 1).trim());
  }
  return null;
}

export function sessionCookie(value: string, request: Request, maxAgeSec: number): string {
  const secure = new URL(request.url).protocol === "https:" ? "; Secure" : "";
  return `saha_session=${encodeURIComponent(value)}; HttpOnly${secure}; SameSite=Lax; Path=/; Max-Age=${maxAgeSec}`;
}

export function clearSessionCookie(request: Request): string {
  const secure = new URL(request.url).protocol === "https:" ? "; Secure" : "";
  return `saha_session=; HttpOnly${secure}; SameSite=Lax; Path=/; Max-Age=0`;
}
