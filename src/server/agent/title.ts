import "server-only";
import { generateText } from "ai";
import { env } from "@/lib/env";
import { logger } from "@/server/logger";
import { openrouter } from "./provider";

export function fallbackTitle(text: string): string {
  const t = text.replace(/\s+/g, " ").trim();
  return t.length > 50 ? `${t.slice(0, 49)}…` : t || "New chat";
}

/** First line, quotes/trailing punctuation stripped, at most 8 words / 60 characters. */
export function cleanTitle(raw: string): string {
  const line = raw.split("\n").find((l) => l.trim()) ?? "";
  const words = line.replace(/^["'“”\s#*]+|["'“”.\s*]+$/g, "").split(/\s+/).filter(Boolean);
  const title = words.slice(0, 8).join(" ");
  return title.length > 60 ? `${title.slice(0, 59).trimEnd()}…` : title;
}

/** Short title for a conversation from its first user message. Never throws. */
export async function generateTitle(firstUserText: string, abortSignal?: AbortSignal): Promise<string> {
  try {
    const { text } = await generateText({
      model: openrouter(env.TITLE_MODEL),
      system:
        "You name chat conversations. Reply with a 3 to 6 word topic label for the user's question, " +
        "like a file name: e.g. 'Unemployment rate in April 2020' or 'Women's participation since 2000'. " +
        "Do NOT answer the question and do not include any numbers you were not given. " +
        "Plain text only: no quotes, no trailing punctuation, no emoji.",
      prompt: `User question:\n${firstUserText.slice(0, 2000)}`,
      // Many current models always reason; keep it minimal and leave room so text isn't cut off.
      maxOutputTokens: 400,
      providerOptions: { openrouter: { reasoning: { effort: "minimal" } } },
      abortSignal,
    });
    return cleanTitle(text) || fallbackTitle(firstUserText);
  } catch (err) {
    logger.warn({ err }, "Title generation failed; using fallback");
    return fallbackTitle(firstUserText);
  }
}
