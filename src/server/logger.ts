import "server-only";
import pino from "pino";
import { env } from "@/lib/env";

export const logger = pino({
  level: env.LOG_LEVEL ?? "info",
  base: undefined,
  redact: ["*.apiKey", "*.authorization", "headers.authorization"],
});
