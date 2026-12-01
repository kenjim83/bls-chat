"use client";

import { Chat } from "@ai-sdk/react";
import type { QueryClient } from "@tanstack/react-query";
import { DefaultChatTransport } from "ai";
import { toast } from "sonner";
import { API_BASE } from "@/lib/api/v1/schemas";
import type { ChatMessage } from "@/lib/chat-types";
import { queryKeys } from "@/lib/queries/keys";

const transport = new DefaultChatTransport<ChatMessage>({
  api: `${API_BASE}/chat`,
  // History lives on the server; send only the newest message plus the request body
  // (the selected model) passed to sendMessage/regenerate.
  prepareSendMessagesRequest: ({ id, messages, body }) => ({
    body: { ...body, id, message: messages[messages.length - 1] },
  }),
});

/** useChat surfaces non-2xx bodies as the error message; unwrap our `{ error: { message } }` shape. */
export function chatErrorMessage(err: Error | undefined): string {
  const raw = err?.message ?? "";
  try {
    const parsed = JSON.parse(raw) as { error?: { message?: string } };
    if (parsed?.error?.message) return parsed.error.message;
  } catch {}
  return raw || "Something went wrong.";
}

/**
 * Chats whose first request was started on the "/" page and are still streaming. The
 * /c/<id> page picks the live instance up so the stream continues without a reload.
 */
const live = new Map<string, Chat<ChatMessage>>();

export function getLiveChat(id: string) {
  return live.get(id);
}

export function createChat(id: string, messages: ChatMessage[], queryClient: QueryClient) {
  const chat: Chat<ChatMessage> = new Chat<ChatMessage>({
    id,
    messages,
    transport,
    onData: (part) => {
      if (part.type === "data-title") {
        queryClient.invalidateQueries({ queryKey: queryKeys.conversations });
      }
    },
    onFinish: () => {
      live.delete(id);
      queryClient.invalidateQueries({ queryKey: queryKeys.conversations });
      queryClient.invalidateQueries({ queryKey: ["search"] });
    },
    onError: (err) => {
      live.delete(id);
      toast.error(chatErrorMessage(err));
    },
  });
  return chat;
}

/** Start a new conversation: send the first message and register the live chat for /c/<id>. */
export function startConversation(
  id: string,
  text: string,
  model: string,
  queryClient: QueryClient,
) {
  const chat = createChat(id, [], queryClient);
  live.set(id, chat);
  void chat.sendMessage({ text }, { body: { model } });
  // The server creates the conversation on this request; show it in the sidebar soon after.
  setTimeout(() => queryClient.invalidateQueries({ queryKey: queryKeys.conversations }), 500);
  return chat;
}
