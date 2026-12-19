import { exports } from "cloudflare:workers";
import { describe, expect, it } from "vitest";

async function get(path: string) {
  return exports.default.fetch(`https://saha.test${path}`, {
    headers: { "cf-connecting-ip": `seo-${crypto.randomUUID()}` },
  });
}

describe("discoverability endpoints", () => {
  it("serves robots.txt as UTF-8 plain text", async () => {
    const response = await get("/robots.txt");
    expect(response.status).toBe(200);
    expect(response.headers.get("content-type")).toBe("text/plain; charset=utf-8");
    const body = await response.text();
    expect(body).toContain("User-agent: *");
    expect(body).toContain("Allow: /");
    expect(body).toContain("Disallow: /admin");
    expect(body).toContain("Disallow: /api/");
    expect(body).toContain("Sitemap: https://maktoub.pages.dev/sitemap.xml");
  });

  it("serves a canonical XML sitemap", async () => {
    const response = await get("/sitemap.xml");
    expect(response.status).toBe(200);
    expect(response.headers.get("content-type")).toBe("application/xml; charset=utf-8");
    const body = await response.text();
    expect(body).toContain("<loc>https://maktoub.pages.dev/</loc>");
    expect(body).toContain("<loc>https://maktoub.pages.dev/write</loc>");
    expect(body).toContain("<loc>https://maktoub.pages.dev/trend</loc>");
    expect(body).toContain("<loc>https://maktoub.pages.dev/store</loc>");
    expect(body).toContain("<loc>https://maktoub.pages.dev/about</loc>");
    expect(body).toContain("<loc>https://maktoub.pages.dev/privacy</loc>");
    expect(body).toContain("<loc>https://maktoub.pages.dev/terms</loc>");
    expect(body).toContain("<loc>https://maktoub.pages.dev/contact</loc>");
    expect(body).not.toContain("/admin");
    expect(body).toContain("<priority>1.0</priority>");
    expect(body).toMatch(/<lastmod>\d{4}-\d{2}-\d{2}<\/lastmod>/);
  });

  it("keeps admin and API responses out of the index", async () => {
    const admin = await get("/admin");
    expect(admin.headers.get("x-robots-tag")).toBe("noindex, nofollow");
    expect(admin.headers.get("cache-control")).toBe("no-store, max-age=0");
    const adminHtml = await admin.text();
    expect(adminHtml).toContain('name="robots" content="noindex, nofollow"');

    const api = await get("/api/health");
    expect(api.headers.get("x-robots-tag")).toBe("noindex, nofollow");
    expect(api.headers.get("content-security-policy")).toContain("script-src 'self'");
    expect(api.headers.get("content-security-policy")).not.toContain("unsafe-inline");
    expect(api.headers.get("content-security-policy")).not.toContain("unsafe-eval");
  });

  it("injects route-specific SEO, canonical, Open Graph, and JSON-LD on public HTML", async () => {
    const home = await get("/");
    expect(home.status).toBe(200);
    expect(home.headers.get("content-type")).toContain("text/html");
    const homeHtml = await home.text();
    expect(homeHtml).toContain("<title>مَكتوب | جدار الرسائل والأمنيات — اكتب رسالتك أو أمنيتك بصمت أو باسمك</title>");
    expect(homeHtml).toContain('rel="canonical" href="https://maktoub.pages.dev/"');
    expect(homeHtml).toContain('name="robots" content="index, follow, max-image-preview:large, max-snippet:-1"');
    expect(homeHtml).toContain('property="og:image" content="https://maktoub.pages.dev/og-maktoub.png"');
    expect(homeHtml).toContain('name="twitter:card" content="summary_large_image"');
    expect(homeHtml).toContain('application/ld+json');
    expect(homeHtml).toContain('"@type":"WebSite"');
    expect(homeHtml).toContain('"alternateName":"Maktoub"');
    expect(homeHtml).toContain("مَكتوب — تطوير ابو قحط");
    expect(homeHtml).toContain("https://maktoub.pages.dev/?q={search_term_string}");
    expect(home.headers.get("content-security-policy")).toContain("script-src 'self'");

    const store = await get("/store");
    const storeHtml = await store.text();
    expect(storeHtml).toContain("<title>مَكتوب | المتجر والمزايا المميزة</title>");
    expect(storeHtml).toContain('rel="canonical" href="https://maktoub.pages.dev/store"');
    expect(storeHtml).toContain('property="og:url" content="https://maktoub.pages.dev/store"');
    expect(storeHtml).toContain("تثبيت الرسالة ٧ أيام");
    expect(storeHtml).toContain("البطاقة الملكية المذهّبة");
    expect(storeHtml).toContain("ختم التوقيع الموثّق");
    expect(storeHtml).toContain("باقة VIP الشاملة");
    expect(storeHtml).toContain('"priceCurrency":"SAR"');
    expect(storeHtml).toContain("https://maktoub.rmz.gg/product/tthbyt-alrsal-fy-alsdar-24-saaa-1");
    expect(storeHtml).toContain("https://maktoub.rmz.gg/product/albtak-almlky-almthhb-6");
    expect(storeHtml).toContain("https://maktoub.rmz.gg/product/khtm-altokyaa-almothk-1");
    expect(storeHtml).toContain("https://maktoub.rmz.gg/product/bak-mktob-vip-alshaml-6");
  });

  it("returns HTTP 404 and noindex for unknown routes while keeping valid SPA paths", async () => {
    const missing = await get("/does-not-exist-xyz");
    expect(missing.status).toBe(404);
    expect(missing.headers.get("x-robots-tag")).toBe("noindex, nofollow");
    const missingHtml = await missing.text();
    expect(missingHtml).toContain('name="robots" content="noindex, nofollow"');
    expect(missingHtml).toContain("الصفحة غير موجودة");

    for (const path of ["/", "/write", "/my", "/trend", "/store", "/about", "/privacy", "/terms", "/contact"]) {
      const response = await get(path);
      expect(response.status).toBe(200);
    }
  });

  it("sets long-term cache headers on hashed assets and day-long cache on static brand files", async () => {
    const hashed = await get("/assets/app-testhash.js");
    expect(hashed.headers.get("cache-control")).toBe("public, max-age=31536000, immutable");

    const photo = await get("/developer.jpg");
    expect(photo.headers.get("cache-control")).toBe("public, max-age=86400");
    const og = await get("/og-maktoub.png");
    expect(og.headers.get("cache-control")).toBe("public, max-age=86400");
    const manifest = await get("/manifest.webmanifest");
    expect(manifest.headers.get("cache-control")).toBe("public, max-age=86400");
  });

  it("serves the Google Search Console verification file without redirecting", async () => {
    const response = await exports.default.fetch("https://saha.test/google1d33acda798bb1fd.html", {
      headers: { "cf-connecting-ip": `seo-${crypto.randomUUID()}` },
      redirect: "manual",
    });
    expect(response.status).toBe(200);
    expect(response.headers.get("location")).toBeNull();
    expect(response.headers.get("content-type")).toBe("text/html");
    const body = await response.text();
    expect(body).toBe("google-site-verification: google1d33acda798bb1fd.html");
    expect(new TextEncoder().encode(body).byteLength).toBe(53);
    expect(body.endsWith("\n")).toBe(false);
  });

  it("serves the web manifest as a static asset", async () => {
    const response = await get("/manifest.webmanifest");
    expect(response.status).toBe(200);
    expect(response.headers.get("content-type")).toBe("application/manifest+json; charset=utf-8");
    const body = await response.text();
    expect(body).toContain('"name": "مَكتوب | رسائل وأمنيات"');
    expect(body).toContain('"short_name": "مَكتوب"');
    expect(body).toContain('"theme_color": "#0F4C5C"');
    expect(body).toContain('"background_color": "#FAF7F2"');
    expect(body).toContain('"lang": "ar"');
    expect(body).toContain('"dir": "rtl"');
    expect(body).not.toContain("<!doctype html>");
  });
});
