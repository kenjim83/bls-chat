/**
 * Request/response contracts for /api/v1. Shared by route handlers and client hooks.
 * Breaking changes go in ../v2; additive changes stay here.
 */
import { z } from "zod";
import { MODEL_IDS } from "@/lib/models";

export const API_BASE = "/api/v1";

export const conversationIdSchema = z
  .string()
  .regex(/^[A-Za-z0-9_-]{1,64}$/, "Invalid conversation id");

export const modelIdSchema = z.enum(MODEL_IDS);

export const conversationSummarySchema = z.object({
  id: z.string(),
  title: z.string().nullable(),
  model: z.string(),
  updatedAt: z.number(),
});
export type ConversationSummary = z.infer<typeof conversationSummarySchema>;

export const listConversationsResponse = z.object({
  conversations: z.array(conversationSummarySchema),
});

export const createConversationRequest = z.object({
  id: conversationIdSchema.optional(),
  model: modelIdSchema,
  title: z.string().trim().min(1).max(200).optional(),
});

export const renameConversationRequest = z.object({
  title: z.string().trim().min(1, "Title cannot be empty").max(200),
});

export const searchHitSchema = z.object({
  conversationId: z.string(),
  title: z.string().nullable(),
  snippet: z.string(),
  updatedAt: z.number(),
});
export type SearchHit = z.infer<typeof searchHitSchema>;

export const modelInfoSchema = z.object({
  id: z.string(),
  label: z.string(),
  contextLength: z.number().nullable(),
  /** USD per 1M tokens */
  promptPrice: z.number().nullable(),
  completionPrice: z.number().nullable(),
});
export type ModelInfo = z.infer<typeof modelInfoSchema>;

/** Body sent by useChat's transport: only the newest message; history is loaded server-side. */
export const chatRequestSchema = z.object({
  id: conversationIdSchema,
  model: modelIdSchema,
  message: z
    .object({
      id: z.string().min(1),
      role: z.literal("user"),
      parts: z.array(z.record(z.string(), z.unknown())).min(1),
    })
    .passthrough(),
});
export type ChatRequest = z.infer<typeof chatRequestSchema>;

export interface ApiError {
  error: { code: string; message: string; details?: unknown };
}

/** Message metadata attached to assistant messages. */
export const messageMetadataSchema = z.object({
  model: z.string().optional(),
  createdAt: z.number().optional(),
});
export type MessageMetadata = z.infer<typeof messageMetadataSchema>;
