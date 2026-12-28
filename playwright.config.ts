import { randomUUID } from "node:crypto";
import { defineConfig } from "@playwright/test";

/**
 * Runs against a production build with its own throwaway database and a stand-in for the AI service, so it touches no
 * real records and costs nothing. Run `pnpm run build` first. E2E_BROWSER can name a browser you already have.
 */
const port = process.env.E2E_PORT ?? "3311",
  ai = process.env.E2E_AI_PORT ?? "3398";
/** Where the mailbox tests run a mail server of their own. Only this one name leads to it. */
process.env.E2E_MAIL_PORT ??= "3396";
// The demo logins of the throwaway database. Set here once, so the tests that run in other processes get the same.
process.env.E2E_PASSWORD ??= randomUUID();

export default defineConfig({
  testDir: "e2e",
  // Sign-in and import change the one database, so tests run one after another.
  workers: 1,
  timeout: 60_000,
  expect: { timeout: 10_000 },
  reporter: "list",
  use: {
    baseURL: `http://localhost:${port}`,
    ...(process.env.E2E_BROWSER ? { launchOptions: { executablePath: process.env.E2E_BROWSER } } : {}),
    screenshot: "only-on-failure",
  },
  webServer: [
    {
      command: "node e2e/ai-stand-in.mjs",
      port: Number(ai),
      env: { STAND_IN_PORT: ai, STAND_IN_WAIT: "150" },
    },
    {
      command: `pnpm run setup && pnpm exec next start -p ${port}`,
      url: `http://localhost:${port}/login`,
      timeout: 120_000,
      env: {
        DATABASE_URL: "",
        DATABASE_URL_UNPOOLED: "",
        PGLITE_DIR: `.data-e2e/${port}-${Date.now()}`,
        DEMO_PASSWORD: process.env.E2E_PASSWORD,
        BETTER_AUTH_SECRET: randomUUID() + randomUUID(),
        BETTER_AUTH_URL: `http://localhost:${port}`,
        OPENROUTER_API_KEY: "stand-in",
        OPENROUTER_URL: `http://127.0.0.1:${ai}`,
        MAILBOX_TEST_SERVER: `mail.company.example 127.0.0.1 ${process.env.E2E_MAIL_PORT}`,
      },
    },
  ],
});
