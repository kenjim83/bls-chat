import "server-only";
import { z } from "zod";
import type { ModelInfo } from "@/lib/api/v1/schemas";
import { MODELS } from "@/lib/models";
import { logger } from "@/server/logger";

const catalogSchema = z.object({
  data: z.array(
    z.object({
      id: z.string(),
      context_length: z.number().nullish(),
      pricing: z.object({ prompt: z.string(), completion: z.string() }).partial().nullish(),
    }).passthrough(),
  ),
});

const TTL_MS = 60 * 60 * 1000;
let cache: { at: number; models: ModelInfo[] } | null = null;

const perMillion = (v?: string) => (v && Number.isFinite(Number(v)) ? Math.round(Number(v) * 1e6 * 1000) / 1000 : null);

/** The curated models, enriched with context length and pricing from OpenRouter (cached 1h). */
export async function getModelInfo(): Promise<ModelInfo[]> {
  if (cache && Date.now() - cache.at < TTL_MS) return cache.models;
  const base = MODELS.map((m) => ({ id: m.id, label: m.label, contextLength: null, promptPrice: null, completionPrice: null }));
  try {
    const res = await fetch("https://openrouter.ai/api/v1/models", { signal: AbortSignal.timeout(8000) });
    if (!res.ok) throw new Error(`OpenRouter /models returned ${res.status}`);
    const { data } = catalogSchema.parse(await res.json());
    const byId = new Map(data.map((d) => [d.id, d]));
    const models = base.map((m) => {
      const d = byId.get(m.id);
      return d
        ? { ...m, contextLength: d.context_length ?? null, promptPrice: perMillion(d.pricing?.prompt), completionPrice: perMillion(d.pricing?.completion) }
        : m;
    });
    cache = { at: Date.now(), models };
    return models;
  } catch (err) {
    logger.warn({ err }, "Could not load OpenRouter model metadata; serving curated list only");
    return base;
  }
}
