"use client";

import { type Chat as ChatInstance, useChat } from "@ai-sdk/react";
import { useQueryClient } from "@tanstack/react-query";
import { isToolUIPart, type ToolUIPart } from "ai";
import { AlertCircleIcon, RotateCcwIcon } from "lucide-react";
import { useState } from "react";
import { SeriesChart, type SeriesChartData } from "@/components/charts/series-chart";
import {
  Conversation,
  ConversationContent,
  ConversationScrollButton,
} from "@/components/ai-elements/conversation";
import { Message, MessageContent, MessageResponse } from "@/components/ai-elements/message";
import { Shimmer } from "@/components/ai-elements/shimmer";
import { Button } from "@/components/ui/button";
import { chatErrorMessage, createChat } from "@/lib/chat-instances";
import type { ChatMessage } from "@/lib/chat-types";
import { DEFAULT_MODEL, isModelId, type ModelId } from "@/lib/models";
import { EmptyState } from "./empty-state";
import { PromptInput } from "./prompt-input";
import { ToolGroup } from "./tool-group";

const LAST_MODEL_KEY = "bls-chat:last-model";

function readLastModel(): ModelId {
  try {
    const v = localStorage.getItem(LAST_MODEL_KEY);
    return v && isModelId(v) ? v : DEFAULT_MODEL;
  } catch {
    return DEFAULT_MODEL;
  }
}

export function Chat({
  id,
  initialMessages = [],
  initialModel,
  chat: liveChat,
  onStartConversation,
}: {
  id: string;
  initialMessages?: ChatMessage[];
  initialModel?: string;
  /** An already-running chat instance (handed over from the new-chat page). */
  chat?: ChatInstance<ChatMessage>;
  /** New-chat mode: start the conversation elsewhere instead of sending here. */
  onStartConversation?: (text: string, model: ModelId) => void;
}) {
  const queryClient = useQueryClient();
  const [model, setModel] = useState<ModelId>(() =>
    initialModel && isModelId(initialModel) ? initialModel : readLastModel(),
  );
  const [chat] = useState(() => liveChat ?? createChat(id, initialMessages, queryClient));

  const changeModel = (m: ModelId) => {
    setModel(m);
    try {
      localStorage.setItem(LAST_MODEL_KEY, m);
    } catch {}
  };

  const { messages, sendMessage, status, stop, error, regenerate } = useChat<ChatMessage>({ chat });

  const busy = status === "submitted" || status === "streaming";

  const send = (text: string) => {
    if (onStartConversation) onStartConversation(text, model);
    else void sendMessage({ text }, { body: { model } });
  };

  return (
    <div className="flex h-full min-h-0 flex-col">
      {messages.length === 0 ? (
        <div className="flex flex-1 items-center justify-center overflow-y-auto p-6">
          <EmptyState onPick={send} />
        </div>
      ) : (
        <Conversation className="min-h-0 flex-1">
          <ConversationContent className="mx-auto w-full max-w-3xl px-4">
            {messages.map((m, i) => (
              <MessageView
                key={m.id}
                message={m}
                streaming={status === "streaming" && i === messages.length - 1}
              />
            ))}
            {status === "submitted" && (
              <Message from="assistant">
                <MessageContent>
                  <Shimmer>Thinking…</Shimmer>
                </MessageContent>
              </Message>
            )}
            {error && !busy && (
              <div
                role="alert"
                className="flex items-center gap-3 rounded-lg border border-destructive/40 bg-destructive/5 p-3 text-sm"
              >
                <AlertCircleIcon className="size-4 shrink-0 text-destructive" />
                <span className="flex-1">{chatErrorMessage(error)}</span>
                <Button size="sm" variant="outline" onClick={() => regenerate({ body: { model } })}>
                  <RotateCcwIcon /> Retry
                </Button>
              </div>
            )}
          </ConversationContent>
          <ConversationScrollButton />
        </Conversation>
      )}
      <div className="mx-auto w-full max-w-3xl px-4 pb-4">
        <PromptInput
          onSubmit={send}
          onStop={stop}
          busy={busy}
          model={model}
          onModelChange={changeModel}
          autoFocus
        />
        <p className="mt-2 text-center text-xs text-muted-foreground">
          Answers use BLS Current Population Survey data. Check the cited series IDs before relying on a number.
        </p>
      </div>
    </div>
  );
}

/**
 * While a reply is still streaming, what (if anything) to show as "working" at its end.
 * Returns null when something visible is already moving: text being typed out, or a tool
 * call in progress (ToolGroup shows its own spinner). Covers the silent gaps: after tool
 * results come back and before the model's next words or tool call arrive.
 */
export function pendingLabel(message: ChatMessage): string | null {
  const last = message.parts.findLast((p) => p.type !== "step-start" && !p.type.startsWith("data-"));
  if (!last) return "Thinking…";
  if (last.type === "text") return last.state === "streaming" && last.text.trim() ? null : "Thinking…";
  if (last.type === "reasoning") return "Thinking…";
  if (isToolUIPart(last)) {
    const running = last.state === "input-streaming" || last.state === "input-available";
    return running ? null : "Analyzing the data…";
  }
  return "Thinking…";
}

function MessageView({ message, streaming = false }: { message: ChatMessage; streaming?: boolean }) {
  if (message.role === "user") {
    return (
      <Message from="user">
        <MessageContent>
          {message.parts.map((p, i) => (p.type === "text" ? <p key={i} className="whitespace-pre-wrap">{p.text}</p> : null))}
        </MessageContent>
      </Message>
    );
  }
  const pending = streaming ? pendingLabel(message) : null;
  // Group runs of consecutive tool calls into one compact line; charts render inline.
  const blocks: ({ kind: "text"; text: string } | { kind: "tools"; parts: ToolUIPart[] } | { kind: "chart"; data: SeriesChartData })[] = [];
  for (const part of message.parts) {
    if (part.type === "text") {
      if (part.text.trim()) blocks.push({ kind: "text", text: part.text });
    } else if (isToolUIPart(part) && part.type !== "dynamic-tool") {
      const prev = blocks[blocks.length - 1];
      if (prev?.kind === "tools") prev.parts.push(part as ToolUIPart);
      else blocks.push({ kind: "tools", parts: [part as ToolUIPart] });
      if (part.type === "tool-show_chart" && part.state === "output-available" && !("error" in part.output)) {
        blocks.push({ kind: "chart", data: part.output as SeriesChartData });
      }
    }
  }

  return (
    <Message from="assistant">
      <MessageContent className="w-full">
        {blocks.map((b, i) =>
          b.kind === "text" ? (
            <MessageResponse key={i}>{b.text}</MessageResponse>
          ) : b.kind === "tools" ? (
            <ToolGroup key={i} parts={b.parts} />
          ) : (
            <SeriesChart key={i} data={b.data} />
          ),
        )}
        {pending && (
          <div role="status" aria-live="polite" className="py-1 text-sm">
            <Shimmer>{pending}</Shimmer>
          </div>
        )}
      </MessageContent>
    </Message>
  );
}
