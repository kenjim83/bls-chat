import type { InferUITools, UIMessage } from "ai";
import type { MessageMetadata } from "@/lib/api/v1/schemas";
import type { BlsTools } from "@/server/agent/tools";

export type ChatDataParts = {
  /** Sent (transient) when the server generates a conversation title. */
  title: { title: string };
};

export type ChatMessage = UIMessage<MessageMetadata, ChatDataParts, InferUITools<BlsTools>>;
