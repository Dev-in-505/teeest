import { describe, expect, it } from "vitest";
import { publicPaymentUrl, publicStcPayInfo } from "../../src/shared/payments";
import {
  normalizeRedeemCode,
  perkFromProductName,
  publicStoreUrl,
  rmzCodesTxt,
  storeLinksFromEnv,
  suggestCategory,
} from "../../src/shared/store";
import {
  categoryFromQuery,
  likePattern,
  normalizeRecipientName,
  normalizeRecipientUsername,
  sanitizeAuthorName,
  sanitizeReplyText,
  sanitizeSearchQuery,
  sanitizeWishText,
} from "../../src/shared/wishes";
import { hmacSha256Hex, sha256Hex, timingSafeEqual } from "../../src/worker/crypto";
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

  it("normalizes Arabic recipient names and usernames", () => {
    expect(normalizeRecipientName("أحمَد")).toBe("احمد");
    expect(normalizeRecipientName("فاطمة")).toBe("فاطمه");
    expect(normalizeRecipientName("ليلى")).toBe("ليلي");
    expect(normalizeRecipientName("  آلاء  ")).toBe("الاء");
    expect(normalizeRecipientUsername("@Sara_1")).toBe("sara_1");
  });

  it("only exposes https payment links", () => {
    expect(publicPaymentUrl("https://buy.stripe.com/test")).toBe("https://buy.stripe.com/test");
    expect(publicPaymentUrl("http://evil.example")).toBeNull();
    expect(publicPaymentUrl("javascript:alert(1)")).toBeNull();
    expect(publicStcPayInfo("  05xxxxxxxx  ")).toBe("05xxxxxxxx");
  });
});

describe("store helpers and smart category", () => {
  it("normalizes RMZ-ready redemption codes and product names", () => {
    expect(normalizeRedeemCode(" mkt-pin-ab12-cd34 ")).toBe("MKT-PIN-AB12-CD34");
    expect(normalizeRedeemCode("MKT VIP 9999 AAAA")).toBe("MKT-VIP-9999-AAAA");
    expect(normalizeRedeemCode("nope")).toBeNull();
    expect(perkFromProductName("تثبيت الرسالة في الأعلى")).toBe("pin");
    expect(perkFromProductName("Royal Gold Card")).toBe("royal");
    expect(rmzCodesTxt(["MKT-PIN-AAAA-BBBB", "MKT-VIP-CCCC-DDDD"])).toBe("MKT-PIN-AAAA-BBBB\nMKT-VIP-CCCC-DDDD\n");
  });

  it("only exposes https RMZ store links and falls back to STORE_URL", () => {
    expect(publicStoreUrl("https://maktoub.rmz.gg")).toBe("https://maktoub.rmz.gg");
    expect(publicStoreUrl("http://evil.example")).toBeNull();
    const links = storeLinksFromEnv({ STORE_URL: "https://maktoub.rmz.gg", STORE_PIN_URL: "https://maktoub.rmz.gg/pin" });
    expect(links.ready).toBe(true);
    expect(links.pin).toBe("https://maktoub.rmz.gg/pin");
    expect(links.vip).toBe("https://maktoub.rmz.gg/product/bak-mktob-vip-alshaml-6");
    const defaults = storeLinksFromEnv({});
    expect(defaults.ready).toBe(true);
    expect(defaults.url).toBe("https://maktoub.rmz.gg");
    expect(defaults.pin).toBe("https://maktoub.rmz.gg/product/tthbyt-alrsal-fy-alsdar-24-saaa-1");
    expect(defaults.royal).toBe("https://maktoub.rmz.gg/product/albtak-almlky-almthhb-6");
    expect(defaults.seal).toBe("https://maktoub.rmz.gg/product/khtm-altokyaa-almothk-1");
    expect(defaults.vip).toBe("https://maktoub.rmz.gg/product/bak-mktob-vip-alshaml-6");
  });

  it("suggests Arabic and English categories from tone", () => {
    expect(suggestCategory("اللهم ارزقنا راحة البال والتيسير")).toBe("prayer");
    expect(suggestCategory("نصيحة اليوم: لا تنس الكلمة الطيبة")).toBe("advice");
    expect(suggestCategory("فضفضة قصيرة لأني تعبت اليوم")).toBe("thought");
    expect(suggestCategory("أتمنى لكم أياماً هادئة وجميلة")).toBe("wish");
    expect(suggestCategory("شكرا لكل من مر من هنا أحبك")).toBe("message");
    expect(suggestCategory("I hope you have a calm day")).toBe("wish");
    expect(suggestCategory("hi")).toBeNull();
  });

  it("signs webhook bodies with HMAC-SHA256", async () => {
    const signature = await hmacSha256Hex("secret", '{"event":"order.created"}');
    expect(signature).toHaveLength(64);
    expect(timingSafeEqual(signature, await hmacSha256Hex("secret", '{"event":"order.created"}'))).toBe(true);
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
    expect(secured.headers.get("strict-transport-security")).toContain("preload");
    expect(secured.headers.get("content-security-policy")).toContain("frame-ancestors 'none'");
    expect(secured.headers.get("content-security-policy")).not.toContain("unsafe-eval");
    expect(secured.headers.get("cross-origin-resource-policy")).toBe("same-origin");
    expect(SECURITY_HEADERS["permissions-policy"]).toContain("camera=()");
  });

  it("rate limits a noisy key and strips prototype pollution", () => {
    const key = `unit-${Date.now()}`;
    expect(isolateRateLimit(key, 2, 60_000).ok).toBe(true);
    expect(isolateRateLimit(key, 2, 60_000).ok).toBe(true);
    expect(isolateRateLimit(key, 2, 60_000).ok).toBe(false);
    const cleaned = stripDangerousKeys(JSON.parse('{"ok":true,"__proto__":{"admin":true},"constructor":{"x":1}}')) as Record<string, unknown>;
    expect(cleaned.ok).toBe(true);
    expect(Object.prototype.hasOwnProperty.call(cleaned, "__proto__")).toBe(false);
  });
});
