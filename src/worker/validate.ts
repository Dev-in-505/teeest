const FORBIDDEN_KEYS = new Set(["__proto__", "prototype", "constructor"]);
export const MAX_BODY_BYTES = 16_384;
const MAX_WEBHOOK_BYTES = 65_536;

export class HttpError extends Error {
  status: number;
  code: string;
  retryAfter?: number;

  constructor(status: number, code: string, retryAfter?: number) {
    super(code);
    this.status = status;
    this.code = code;
    this.retryAfter = retryAfter;
  }
}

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

export function jsonContentType(request: Request): boolean {
  const header = request.headers.get("content-type") ?? "";
  return header.toLowerCase().split(";")[0]?.trim() === "application/json";
}

export async function readRawBody(request: Request, maxBytes = MAX_BODY_BYTES): Promise<string | null> {
  const length = Number(request.headers.get("content-length") ?? "0");
  if (Number.isFinite(length) && length > maxBytes) return null;
  const raw = await request.text();
  const bytes = new TextEncoder().encode(raw).byteLength;
  if (bytes > maxBytes) return null;
  return raw;
}

export function parseJsonObject(raw: string): Record<string, unknown> {
  try {
    const parsed = JSON.parse(raw) as unknown;
    const cleaned = stripDangerousKeys(parsed);
    return isPlainObject(cleaned) ? cleaned : {};
  } catch {
    return {};
  }
}

export async function readJsonBody(request: Request, options?: { required?: boolean }): Promise<Record<string, unknown>> {
  const required = options?.required !== false;
  const lengthHeader = request.headers.get("content-length");
  const length = Number(lengthHeader ?? "0");
  if (Number.isFinite(length) && length > MAX_BODY_BYTES) throw new HttpError(413, "payload_too_large");

  if (required && !jsonContentType(request)) {
    const rawPeek = lengthHeader === "0" || request.body == null ? "" : null;
    if (rawPeek === "") return {};
    throw new HttpError(415, "unsupported_media_type");
  }

  const raw = await readRawBody(request, MAX_BODY_BYTES);
  if (raw == null) throw new HttpError(413, "payload_too_large");
  if (!raw) return {};
  if (!jsonContentType(request) && required) throw new HttpError(415, "unsupported_media_type");
  return parseJsonObject(raw);
}

export async function readOptionalJsonBody(request: Request): Promise<Record<string, unknown>> {
  const type = request.headers.get("content-type");
  if (!type) {
    const raw = await readRawBody(request, MAX_BODY_BYTES);
    if (raw == null) throw new HttpError(413, "payload_too_large");
    return {};
  }
  return readJsonBody(request);
}

export async function readWebhookBody(request: Request): Promise<{ raw: string; body: Record<string, unknown> } | null> {
  const raw = await readRawBody(request, MAX_WEBHOOK_BYTES);
  if (raw == null) return null;
  try {
    const parsed = JSON.parse(raw) as unknown;
    return { raw, body: isPlainObject(parsed) ? parsed : {} };
  } catch {
    return { raw, body: {} };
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

export const ADMIN_COOKIE = "maktoub_admin";
export const ADMIN_SESSION_TTL_SEC = 30 * 60;

export function adminSessionCookie(value: string, request: Request, maxAgeSec: number): string {
  const secure = new URL(request.url).protocol === "https:" ? "; Secure" : "";
  return `${ADMIN_COOKIE}=${encodeURIComponent(value)}; HttpOnly${secure}; SameSite=Strict; Path=/; Max-Age=${maxAgeSec}`;
}

export function clearAdminSessionCookie(request: Request): string {
  const secure = new URL(request.url).protocol === "https:" ? "; Secure" : "";
  return `${ADMIN_COOKIE}=; HttpOnly${secure}; SameSite=Strict; Path=/; Max-Age=0`;
}

export function sessionCookie(value: string, request: Request, maxAgeSec: number): string {
  const secure = new URL(request.url).protocol === "https:" ? "; Secure" : "";
  return `saha_session=${encodeURIComponent(value)}; HttpOnly${secure}; SameSite=Lax; Path=/; Max-Age=${maxAgeSec}`;
}

export function clearSessionCookie(request: Request): string {
  const secure = new URL(request.url).protocol === "https:" ? "; Secure" : "";
  return `saha_session=; HttpOnly${secure}; SameSite=Lax; Path=/; Max-Age=0`;
}
