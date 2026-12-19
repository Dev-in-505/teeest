import { describe, expect, it } from "vitest";
import {
  isPlayerId,
  isUsername,
  levelFromXp,
  publicPaymentUrl,
  sanitizePassword,
  sanitizeUsername,
  xpForResult,
} from "../../src/shared/accounts";
import { parseJson } from "../../src/shared/protocol";
import { hashPassword, hmacSign, hmacVerify, verifyPassword, PBKDF2_ITERATIONS } from "../../src/worker/crypto";
import { applySecurityHeaders, isolateRateLimit, SECURITY_HEADERS } from "../../src/worker/security";
import { parseCookie, sessionCookie, stripDangerousKeys } from "../../src/worker/validate";

describe("account validators", () => {
  it("accepts memorable player ids and usernames", () => {
    expect(isPlayerId("SAHA-4829")).toBe(true);
    expect(isPlayerId("saha-4829")).toBe(true);
    expect(isPlayerId("NOPE")).toBe(false);
    expect(isUsername("falcon_1")).toBe(true);
    expect(sanitizeUsername("ab")).toBeNull();
    expect(sanitizePassword("short")).toBeNull();
    expect(sanitizePassword("longenough")).toBe("longenough");
    expect(levelFromXp(0)).toBe(1);
    expect(levelFromXp(250)).toBe(3);
    expect(xpForResult("win")).toBe(40);
  });

  it("only exposes https payment links", () => {
    expect(publicPaymentUrl("https://buy.stripe.com/test")).toBe("https://buy.stripe.com/test");
    expect(publicPaymentUrl("http://evil.example")).toBeNull();
    expect(publicPaymentUrl("javascript:alert(1)")).toBeNull();
  });
});

describe("password hashing and sessions", () => {
  it("hashes with PBKDF2-SHA256 and verifies", async () => {
    expect(PBKDF2_ITERATIONS).toBe(100_000);
    const hashed = await hashPassword("correct horse");
    expect(hashed.hash).not.toBe("correct horse");
    expect(await verifyPassword("correct horse", hashed.hash, hashed.salt)).toBe(true);
    expect(await verifyPassword("wrong horse", hashed.hash, hashed.salt)).toBe(false);
  });

  it("signs and verifies HMAC session payloads", async () => {
    const sig = await hmacSign("unit-secret", "ses_abc");
    expect(await hmacVerify("unit-secret", "ses_abc", sig)).toBe(true);
    expect(await hmacVerify("unit-secret", "ses_abc", "tampered")).toBe(false);
  });
});

describe("security helpers", () => {
  it("adds strict headers to responses", async () => {
    const secured = applySecurityHeaders(new Response("ok"));
    expect(secured.headers.get("x-content-type-options")).toBe("nosniff");
    expect(secured.headers.get("x-frame-options")).toBe("DENY");
    expect(secured.headers.get("referrer-policy")).toBe("strict-origin-when-cross-origin");
    expect(secured.headers.get("strict-transport-security")).toContain("max-age=31536000");
    expect(secured.headers.get("content-security-policy")).toContain("frame-ancestors 'none'");
    expect(SECURITY_HEADERS["permissions-policy"]).toContain("camera=()");
  });

  it("rate limits a noisy key", () => {
    const key = `unit-${Date.now()}`;
    expect(isolateRateLimit(key, 2, 60_000)).toBe(true);
    expect(isolateRateLimit(key, 2, 60_000)).toBe(true);
    expect(isolateRateLimit(key, 2, 60_000)).toBe(false);
  });

  it("strips prototype pollution keys and parses cookies", () => {
    const cleaned = stripDangerousKeys(JSON.parse('{"ok":true,"__proto__":{"admin":true},"constructor":{"x":1}}')) as Record<string, unknown>;
    expect(cleaned.ok).toBe(true);
    expect(Object.prototype.hasOwnProperty.call(cleaned, "__proto__")).toBe(false);
    expect(parseJson('{"type":"hello","__proto__":{"x":1}}')).toEqual({ type: "hello" });
    expect(parseCookie("a=1; saha_session=ses_1.sig; b=2", "saha_session")).toBe("ses_1.sig");
    const cookie = sessionCookie("ses_1.sig", new Request("https://saha.test/"), 60);
    expect(cookie).toContain("HttpOnly");
    expect(cookie).toContain("Secure");
    expect(cookie).toContain("SameSite=Lax");
  });
});
