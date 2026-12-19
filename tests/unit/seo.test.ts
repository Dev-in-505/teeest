import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import {
  applySeoToHtml,
  isKnownSpaPath,
  jsonLdGraph,
  robotsTxt,
  seoForPath,
  sitemapXml,
} from "../../src/shared/seo";

const root = join(dirname(fileURLToPath(import.meta.url)), "../..");

function jpegSize(bytes: Buffer): { width: number; height: number } {
  let offset = 2;
  while (offset < bytes.length - 8) {
    if (bytes[offset] !== 0xff) {
      offset += 1;
      continue;
    }
    const marker = bytes[offset + 1]!;
    if (marker === 0xc0 || marker === 0xc1 || marker === 0xc2) {
      return { height: bytes.readUInt16BE(offset + 5), width: bytes.readUInt16BE(offset + 7) };
    }
    if (marker === 0xd8 || marker === 0xd9 || marker === 0x01 || (marker >= 0xd0 && marker <= 0xd7)) {
      offset += 2;
      continue;
    }
    offset += 2 + bytes.readUInt16BE(offset + 2);
  }
  throw new Error("JPEG dimensions not found");
}

describe("seo helpers", () => {
  it("emits the required robots.txt directives", () => {
    expect(robotsTxt()).toBe(
      ["User-agent: *", "Allow: /", "Disallow: /admin", "Disallow: /api/", "Sitemap: https://maktoub.pages.dev/sitemap.xml", ""].join("\n"),
    );
  });

  it("lists canonical sitemap URLs with lastmod, changefreq, and priority", () => {
    const xml = sitemapXml("2026-12-19");
    expect(xml).toContain('<?xml version="1.0" encoding="UTF-8"?>');
    expect(xml).toContain("<loc>https://maktoub.pages.dev/</loc>");
    expect(xml).toContain("<changefreq>hourly</changefreq>");
    expect(xml).toContain("<priority>1.0</priority>");
    expect(xml).toContain("<loc>https://maktoub.pages.dev/write</loc>");
    expect(xml).toContain("<changefreq>daily</changefreq>");
    expect(xml).toContain("<loc>https://maktoub.pages.dev/trend</loc>");
    expect(xml).toContain("<loc>https://maktoub.pages.dev/store</loc>");
    expect(xml).toContain("<loc>https://maktoub.pages.dev/about</loc>");
    expect(xml).toContain("<loc>https://maktoub.pages.dev/privacy</loc>");
    expect(xml).toContain("<loc>https://maktoub.pages.dev/terms</loc>");
    expect(xml).toContain("<loc>https://maktoub.pages.dev/contact</loc>");
    expect(xml).not.toContain("/admin");
    expect(xml).toContain("<changefreq>weekly</changefreq>");
    expect(xml).toContain("<lastmod>2026-12-19</lastmod>");
    expect(xml).toContain("<priority>0.9</priority>");
    const published = readFileSync(join(root, "public/sitemap.xml"), "utf8");
    expect(published).toContain("<loc>https://maktoub.pages.dev/about</loc>");
    expect(published).toContain("<loc>https://maktoub.pages.dev/privacy</loc>");
    expect(published).toContain("<loc>https://maktoub.pages.dev/terms</loc>");
    expect(published).toContain("<loc>https://maktoub.pages.dev/contact</loc>");
    expect(published).not.toContain("/admin");
  });

  it("builds route-aware titles, canonicals, and noindex for admin", () => {
    const home = seoForPath("/");
    expect(home.title).toBe("مَكتوب | جدار الرسائل والأمنيات — اكتب رسالتك أو أمنيتك بصمت أو باسمك");
    expect(home.canonical).toBe("https://maktoub.pages.dev/");
    expect(home.robots).toContain("index, follow");
    expect(seoForPath("/store").title).toContain("المتجر");
    expect(seoForPath("/store").canonical).toBe("https://maktoub.pages.dev/store");
    expect(seoForPath("/write").canonical).toBe("https://maktoub.pages.dev/write");
    expect(seoForPath("/trend").canonical).toBe("https://maktoub.pages.dev/trend");
    const admin = seoForPath("/admin");
    expect(admin.noindex).toBe(true);
    expect(admin.robots).toBe("noindex, nofollow");
    expect(admin.jsonLd).toBe(false);
    const missing = seoForPath("/does-not-exist-xyz");
    expect(missing.noindex).toBe(true);
    expect(missing.robots).toBe("noindex, nofollow");
    expect(missing.title).toContain("الصفحة غير موجودة");
    expect(isKnownSpaPath("/")).toBe(true);
    expect(isKnownSpaPath("/write")).toBe(true);
    expect(isKnownSpaPath("/my")).toBe(true);
    expect(isKnownSpaPath("/about")).toBe(true);
    expect(isKnownSpaPath("/name/نورة")).toBe(true);
    expect(isKnownSpaPath("/does-not-exist-xyz")).toBe(false);
  });

  it("includes WebSite, Organization, and OnlineStore JSON-LD", () => {
    const graph = jsonLdGraph()["@graph"] as Array<Record<string, unknown>>;
    expect(graph.map((node) => node["@type"])).toEqual(["WebSite", "Organization", "OnlineStore"]);
    expect(graph[0]?.name).toBe("مَكتوب");
    expect(graph[0]?.alternateName).toBe("Maktoub");
    expect(JSON.stringify(graph[0])).toContain("https://maktoub.pages.dev/?q={search_term_string}");
    expect(graph[1]?.name).toBe("مَكتوب — تطوير ابو قحط");
    expect(graph[1]?.sameAs).toEqual(["https://maktoub.rmz.gg", "https://x.com/plhkla?s=11"]);
    expect(JSON.stringify(graph[2])).toContain("تثبيت الرسالة ٧ أيام");
    expect(JSON.stringify(graph[2])).toContain("باقة VIP الشاملة");
    expect(JSON.stringify(graph[2])).toContain('"price":"29"');
    expect(JSON.stringify(graph[2])).toContain("https://maktoub.rmz.gg/product/tthbyt-alrsal-fy-alsdar-24-saaa-1");
    expect(JSON.stringify(graph[2])).toContain("https://maktoub.rmz.gg/product/albtak-almlky-almthhb-6");
    expect(JSON.stringify(graph[2])).toContain("https://maktoub.rmz.gg/product/khtm-altokyaa-almothk-1");
    expect(JSON.stringify(graph[2])).toContain("https://maktoub.rmz.gg/product/bak-mktob-vip-alshaml-6");
  });

  it("ships a 256×256 developer portrait between 12 KB and 25 KB", () => {
    const bytes = readFileSync(join(root, "public/developer.jpg"));
    expect(bytes.byteLength).toBeGreaterThanOrEqual(12_000);
    expect(bytes.byteLength).toBeLessThanOrEqual(25_000);
    expect(jpegSize(bytes)).toEqual({ width: 256, height: 256 });
  });

  it("rewrites the HTML shell with route metadata", () => {
    const html = `<!doctype html><html><head><!--seo-start--><title>old</title><!--seo-end--></head><body></body></html>`;
    const rewritten = applySeoToHtml(html, seoForPath("/store"));
    expect(rewritten).toContain("<title>مَكتوب | المتجر والمزايا المميزة</title>");
    expect(rewritten).toContain('rel="canonical" href="https://maktoub.pages.dev/store"');
    expect(rewritten).toContain('property="og:locale" content="ar_SA"');
    expect(rewritten).toContain('name="twitter:card" content="summary_large_image"');
    expect(rewritten).toContain('application/ld+json');
  });
});
