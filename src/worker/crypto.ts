const encoder = new TextEncoder();
const COMPARE_KEY = "maktoub:compare:v1";

export const HASH_DOMAINS = {
  redeemCode: "maktoub:redeem-code:v1",
  deleteToken: "maktoub:delete-token:v1",
  replyCode: "maktoub:reply-code:v1",
  clientIp: "maktoub:client-ip:v1",
  deviceId: "maktoub:device-id:v1",
  vipToken: "maktoub:vip-token:v1",
  coupon: "maktoub:coupon:v1",
  hint: "maktoub:hint:v1",
} as const;

export function randomHex(byteLength = 32): string {
  const bytes = new Uint8Array(byteLength);
  crypto.getRandomValues(bytes);
  return [...bytes].map((byte) => byte.toString(16).padStart(2, "0")).join("");
}

export function randomId(): string {
  return crypto.randomUUID();
}

export function bytesToHex(bytes: ArrayBuffer | ArrayBufferView): string {
  const view = bytes instanceof ArrayBuffer ? new Uint8Array(bytes) : new Uint8Array(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  return [...view].map((byte) => byte.toString(16).padStart(2, "0")).join("");
}

export async function sha256Hex(value: string): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", encoder.encode(value));
  return bytesToHex(digest);
}

export async function hmacSha256Bytes(secret: string, value: string): Promise<ArrayBuffer> {
  const key = await crypto.subtle.importKey("raw", encoder.encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  return crypto.subtle.sign("HMAC", key, encoder.encode(value));
}

export async function hmacSha256Hex(secret: string, value: string): Promise<string> {
  return bytesToHex(await hmacSha256Bytes(secret, value));
}

function constantTimeEqual(a: Uint8Array, b: Uint8Array): boolean {
  if (a.byteLength !== b.byteLength) return false;
  const subtle = crypto.subtle as SubtleCrypto & {
    timingSafeEqual?: (left: ArrayBufferView, right: ArrayBufferView) => boolean;
  };
  if (typeof subtle.timingSafeEqual === "function") {
    return subtle.timingSafeEqual(a, b);
  }
  let diff = 0;
  for (let i = 0; i < a.byteLength; i++) diff |= a[i]! ^ b[i]!;
  return diff === 0;
}

export function timingSafeEqualBytes(left: ArrayBuffer | ArrayBufferView, right: ArrayBuffer | ArrayBufferView): boolean {
  const a = left instanceof ArrayBuffer ? new Uint8Array(left) : new Uint8Array(left.buffer, left.byteOffset, left.byteLength);
  const b = right instanceof ArrayBuffer ? new Uint8Array(right) : new Uint8Array(right.buffer, right.byteOffset, right.byteLength);
  return constantTimeEqual(a, b);
}

export function timingSafeEqual(left: string, right: string): boolean {
  return constantTimeEqual(encoder.encode(left), encoder.encode(right));
}

export async function secretsMatch(provided: string, expected: string): Promise<boolean> {
  const [left, right] = await Promise.all([hmacSha256Bytes(COMPARE_KEY, provided), hmacSha256Bytes(COMPARE_KEY, expected)]);
  return timingSafeEqualBytes(left, right);
}

export async function domainHash(domain: string, value: string): Promise<string> {
  return sha256Hex(`${domain}:${value}`);
}

export async function domainHmac(pepper: string, domain: string, value: string): Promise<string> {
  return hmacSha256Hex(pepper, `${domain}:${value}`);
}

export function randomAlphabet(length: number, alphabet: string): string {
  const bytes = new Uint8Array(length);
  crypto.getRandomValues(bytes);
  let out = "";
  for (const byte of bytes) out += alphabet[byte % alphabet.length]!;
  return out;
}

export function maskStoreCode(code: string): string {
  const compact = code.trim().toUpperCase();
  const match = compact.match(/^(MKT-(?:PIN|ROYAL|VIP|SEAL)-)[A-Z0-9]{4}-([A-Z0-9]{4})$/);
  if (!match) return "MKT-••••";
  return `${match[1]}••••${match[2]}`;
}

export interface AdminSessionClaims {
  v: number;
  exp: number;
  n: string;
}

export async function signAdminSession(secret: string, ttlMs: number, now = Date.now()): Promise<{ token: string; id: string; exp: number }> {
  const id = randomHex(16);
  const exp = now + ttlMs;
  const payload = btoa(JSON.stringify({ v: 1, exp, n: id }));
  const signature = await hmacSha256Hex(secret, `maktoub:admin-session:v1:${payload}`);
  return { token: `${payload}.${signature}`, id, exp };
}

export async function readAdminSession(secret: string, token: string, now = Date.now()): Promise<AdminSessionClaims | null> {
  const dot = token.lastIndexOf(".");
  if (dot <= 0) return null;
  const payload = token.slice(0, dot);
  const signature = token.slice(dot + 1);
  if (!payload || !signature) return null;
  const expected = await hmacSha256Hex(secret, `maktoub:admin-session:v1:${payload}`);
  if (!(await secretsMatch(signature, expected))) return null;
  try {
    const parsed = JSON.parse(atob(payload)) as { v?: number; exp?: number; n?: string };
    if (parsed.v !== 1 || typeof parsed.exp !== "number" || parsed.exp <= now || typeof parsed.n !== "string" || !parsed.n) return null;
    return { v: 1, exp: parsed.exp, n: parsed.n };
  } catch {
    return null;
  }
}

export async function verifyAdminSession(secret: string, token: string, now = Date.now()): Promise<boolean> {
  return Boolean(await readAdminSession(secret, token, now));
}
