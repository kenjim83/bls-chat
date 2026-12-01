import "server-only";
import { createOpenRouter } from "@openrouter/ai-sdk-provider";
import { env } from "@/lib/env";

export const openrouter = createOpenRouter({
  apiKey: env.OPENROUTER_API_KEY,
  appName: "BLS Labor Data Chat",
});
