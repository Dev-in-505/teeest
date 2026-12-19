import { describe, expect, it } from "vitest";
import { publicPaymentUrl, publicStcPayInfo } from "../../src/shared/payments";
import {
  categoryFromQuery,
  likePattern,
  sanitizeAuthorName,
  sanitizeReplyText,
  sanitizeSearchQuery,
  sanitizeWishText,
} from "../../src/shared/wishes";
import { sha256Hex, timingSafeEqual } from "../../src/worker/crypto";
import { applySecurityHeaders, isolateRateLimit, SECURITY_HEADERS } from "../../src/worker/security";
import { stripDangerousKeys } from "../../src/worker/validate";

describe("wish validators", () => {
  it("accepts warm messages and rejects short or oversized text", () => {
    expect(sanitizeWishText("يا رب")).toBe("يا رب");
    expect(sanitizeWishText("ab")).toBeNull();
    expect(sanitizeWishText("x".repeat(2001))).toBeNull();
    expect(sanitizeReplyText("آمين")).toBe("آمين");
    expect(sanitizeReplyText("ا")).toBeNull();
    expect(sanitizeAuthorName("نورة")).toBe("نورة");
    expect(sanitizeAuthorName("n".repeat(41))).toBeNull();
  });

  it("normalizes search queries and category aliases", () => {
    expect(sanitizeSearchQuery("  أمنية   جميلة ")).toBe("أمنية جميلة");
    expect(categoryFromQuery("أمنية")).toBe("wish");
    expect(categoryFromQuery("prayer")).toBe("prayer");
    expect(likePattern("100%_ok")).toBe("%100\\%\\_ok%");
  });

  it("only exposes https payment links", () => {
    expect(publicPaymentUrl("https://buy.stripe.com/test")).toBe("https://buy.stripe.com/test");
    expect(publicPaymentUrl("http://evil.example")).toBeNull();
    expect(publicPaymentUrl("javascript:alert(1)")).toBeNull();
    expect(publicStcPayInfo("  05xxxxxxxx  ")).toBe("05xxxxxxxx");
  });
});

describe("delete token hashing", () => {
  it("hashes tokens and compares them in constant time", async () => {
    const hash = await sha256Hex("a".repeat(64));
    expect(hash).toHaveLength(64);
    expect(timingSafeEqual(hash, hash)).toBe(true);
    expect(timingSafeEqual(hash, "b".repeat(64))).toBe(false);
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

  it("rate limits a noisy key and strips prototype pollution", () => {
    const key = `unit-${Date.now()}`;
    expect(isolateRateLimit(key, 2, 60_000)).toBe(true);
    expect(isolateRateLimit(key, 2, 60_000)).toBe(true);
    expect(isolateRateLimit(key, 2, 60_000)).toBe(false);
    const cleaned = stripDangerousKeys(JSON.parse('{"ok":true,"__proto__":{"admin":true},"constructor":{"x":1}}')) as Record<string, unknown>;
    expect(cleaned.ok).toBe(true);
    expect(Object.prototype.hasOwnProperty.call(cleaned, "__proto__")).toBe(false);
  });
});
