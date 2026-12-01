import { createEnv } from "@t3-oss/env-nextjs";
import { z } from "zod";

/**
 * Server-side environment for the Next.js app. All variables are server-only;
 * reading them from a client component throws.
 * The BLS import script has its own small schema (see scripts/bls-import.ts),
 * so it does not need OPENROUTER_API_KEY.
 */
export const env = createEnv({
  server: {
    OPENROUTER_API_KEY: z.string().min(1, "Set OPENROUTER_API_KEY in .env"),
    APP_DB_PATH: z.string().default("./data/app.db"),
    BLS_DB_PATH: z.string().default("./data/bls.db"),
    TITLE_MODEL: z.string().default("z-ai/glm-5.3-flash"),
    LOG_LEVEL: z.enum(["trace", "debug", "info", "warn", "error", "fatal"]).default("info"),
  },
  client: {},
  runtimeEnv: {
    OPENROUTER_API_KEY: process.env.OPENROUTER_API_KEY,
    APP_DB_PATH: process.env.APP_DB_PATH,
    BLS_DB_PATH: process.env.BLS_DB_PATH,
    TITLE_MODEL: process.env.TITLE_MODEL,
    LOG_LEVEL: process.env.LOG_LEVEL,
  },
  emptyStringAsUndefined: true,
  // Unit tests and `next build` (Docker) run without secrets; the server validates at runtime.
  skipValidation: process.env.VITEST === "true" || !!process.env.SKIP_ENV_VALIDATION,
});
