import {
  convertToModelMessages,
  createIdGenerator,
  createUIMessageStream,
  createUIMessageStreamResponse,
  isStepCount,
  streamText,
  toUIMessageStream,
  validateUIMessages,
} from "ai";
import { chatRequestSchema, messageMetadataSchema } from "@/lib/api/v1/schemas";
import type { ChatMessage } from "@/lib/chat-types";
import { createBlsTools } from "@/server/agent/tools";
import { openrouter } from "@/server/agent/provider";
import { buildSystemPrompt } from "@/server/agent/system-prompt";
import { generateTitle } from "@/server/agent/title";
import { getBlsDb } from "@/server/bls/db";
import { getImportMeta } from "@/server/bls/queries";
import { getAppDb } from "@/server/db/app/client";
import {
  createConversation,
  getConversation,
  loadMessages,
  messageText,
  saveMessages,
  setTitleIfEmpty,
} from "@/server/db/app/repo";
import { handler, HttpError, parseJson } from "@/server/http";
import { logger } from "@/server/logger";

const MAX_STEPS = 12;
const generateMessageId = createIdGenerator({ prefix: "msg", size: 16 });

export const POST = handler(async (req: Request) => {
  const body = await parseJson(req, chatRequestSchema);
  const appDb = getAppDb();
  const blsDb = getBlsDb();
  const log = logger.child({ conversationId: body.id, model: body.model });

  const existing = getConversation(appDb, body.id);
  const conversation = existing ?? createConversation(appDb, { id: body.id, model: body.model });
  const previous = existing ? loadMessages(appDb, body.id) : [];

  const tools = createBlsTools(blsDb, (e) => log.info(e, "tool call"));

  let messages: ChatMessage[];
  try {
    // If the client resent an existing message (retry/regenerate), drop it and everything after it.
    const resentAt = previous.findIndex((m) => m.id === body.message.id);
    const history = resentAt >= 0 ? previous.slice(0, resentAt) : previous;
    messages = await validateUIMessages<ChatMessage>({
      messages: [...history, body.message],
      tools,
      // User messages carry no metadata; assistant messages carry { model, createdAt }.
      metadataSchema: messageMetadataSchema.optional(),
    });
  } catch (err) {
    throw new HttpError(400, "invalid_messages", err instanceof Error ? err.message : "Invalid messages");
  }

  // Persist the user's message right away so it survives a failed generation.
  saveMessages(appDb, body.id, messages, body.model);

  const needsTitle = !conversation.title;
  const firstUserText = messageText(messages.find((m) => m.role === "user")!);
  const meta = getImportMeta(blsDb);
  const started = Date.now();

  const stream = createUIMessageStream<ChatMessage>({
    originalMessages: messages,
    generateId: generateMessageId,
    execute: async ({ writer }) => {
      // Title generation runs in parallel with the answer and never delays it.
      const titlePromise = needsTitle
        ? generateTitle(firstUserText, req.signal).then((title) => {
            if (setTitleIfEmpty(appDb, body.id, title)) {
              writer.write({ type: "data-title", data: { title }, transient: true });
            }
          })
        : Promise.resolve();

      const result = streamText({
        model: openrouter(body.model),
        system: buildSystemPrompt({ importedAt: meta.imported_at, latestPeriod: meta.latest_period }),
        messages: await convertToModelMessages(messages, { tools }),
        tools,
        stopWhen: isStepCount(MAX_STEPS),
        // Always leave the last step for a written answer instead of another tool call.
        prepareStep: async ({ stepNumber }) =>
          stepNumber >= MAX_STEPS - 1 ? { toolChoice: "none" as const } : undefined,
        onError: ({ error }) => log.error({ err: error }, "streamText error"),
      });
      // Keep generating (and saving) even if the browser disconnects.
      result.consumeStream();

      writer.merge(
        toUIMessageStream({
          stream: result.stream,
          sendStart: true,
          messageMetadata: ({ part }) =>
            part.type === "start" ? { model: body.model, createdAt: Date.now() } : undefined,
          onError: (error) => {
            log.error({ err: error }, "stream error");
            return error instanceof Error ? error.message : "The model request failed.";
          },
        }),
      );
      await titlePromise;
    },
    onEnd: ({ messages: finalMessages }) => {
      saveMessages(appDb, body.id, finalMessages, body.model);
      log.info({ ms: Date.now() - started, messages: finalMessages.length }, "chat turn saved");
    },
  });

  return createUIMessageStreamResponse({ stream });
});
