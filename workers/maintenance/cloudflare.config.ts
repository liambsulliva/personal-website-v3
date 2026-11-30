import { defineConfig, triggers } from "cf/config";

// The account comes from CLOUDFLARE_ACCOUNT_ID at deploy time, because the repo is public.
export default defineConfig({
  worker: {
    name: "site-maintenance",
    compatibilityDate: "2026-11-29",
    entrypoint: "./src/index.ts",
    workersDev: false,
    triggers: [
      triggers.fetch({ pattern: "liambsullivan.com/*", zone: "liambsullivan.com" }),
      triggers.fetch({ pattern: "www.liambsullivan.com/*", zone: "liambsullivan.com" }),
    ],
  },
});
