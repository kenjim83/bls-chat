/**
 * Curated OpenRouter models shown in the picker. OpenRouter has no popularity API, so
 * this list is maintained by hand. Seeded on 2026-11-30 from the weekly top models at
 * https://openrouter.ai/rankings; every entry supports tool calling.
 */
export const MODELS = [
  { id: "deepseek/deepseek-v4.1-flash-1017", label: "DeepSeek V4.1 Flash" },
  { id: "tencent/hy4-flash", label: "Hy4 Flash" },
  { id: "z-ai/glm-5.3-flash", label: "GLM 5.3 Flash" },
  { id: "openai/gpt-6-luna", label: "GPT-6 Luna" },
  { id: "anthropic/claude-opus-5.5", label: "Claude Opus 5.5" },
] as const;

export type ModelId = (typeof MODELS)[number]["id"];

export const DEFAULT_MODEL: ModelId = MODELS[0].id;

export const MODEL_IDS = MODELS.map((m) => m.id) as [ModelId, ...ModelId[]];

export function isModelId(id: string): id is ModelId {
  return (MODEL_IDS as string[]).includes(id);
}
