import { cloudflareTest } from "@cloudflare/vitest-plugin";
import { defineConfig } from "vitest/config";

export default defineConfig({
  plugins: [
    cloudflareTest({
      wrangler: { configPath: "./wrangler.jsonc" },
      miniflare: {
        bindings: {
          ADMIN_SECRET: "test-admin-secret-maktoub",
          STORE_WEBHOOK_SECRET: "test-webhook-secret-maktoub",
        },
      },
    }),
  ],
  test: {
    name: "worker",
    include: ["tests/worker/**/*.test.ts"],
  },
});
