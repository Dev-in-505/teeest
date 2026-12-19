import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { GSC_VERIFICATION_BODY, GSC_VERIFICATION_PATH } from "../../src/worker/seo";

const root = join(dirname(fileURLToPath(import.meta.url)), "../..");

describe("Google Search Console verification asset", () => {
  it("keeps the public HTML token at exactly 53 bytes with no trailing newline", () => {
    const bytes = readFileSync(join(root, "public/google1d33acda798bb1fd.html"));
    expect(bytes.byteLength).toBe(53);
    expect(bytes.equals(Buffer.from("google-site-verification: google1d33acda798bb1fd.html"))).toBe(true);
    expect(bytes.includes(0x0a)).toBe(false);
    expect(GSC_VERIFICATION_PATH).toBe("/google1d33acda798bb1fd.html");
    expect(GSC_VERIFICATION_BODY).toBe("google-site-verification: google1d33acda798bb1fd.html");
  });

  it("disables Cloudflare HTML redirects while keeping the v3 migration tag", () => {
    const wrangler = readFileSync(join(root, "wrangler.jsonc"), "utf8");
    expect(wrangler).toContain('"html_handling": "none"');
    expect(wrangler).toContain('"tag": "v3"');
    expect(wrangler).not.toContain('"tag": "v4"');
  });

  it("disables production source maps", () => {
    const vite = readFileSync(join(root, "vite.config.ts"), "utf8");
    expect(vite).toContain("sourcemap: false");
    expect(vite).not.toContain("sourcemap: true");
  });
});
