"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import type { ConversationSummary, SearchHit } from "@/lib/api/v1/schemas";
import type { ChatMessage } from "@/lib/chat-types";
import { errorMessage, http } from "@/lib/http";
import { queryKeys } from "./keys";

export function useConversations() {
  return useQuery({
    queryKey: queryKeys.conversations,
    queryFn: async () =>
      (await http.get<{ conversations: ConversationSummary[] }>("/conversations")).data.conversations,
  });
}

export interface ConversationDetail {
  conversation: ConversationSummary & { createdAt: number };
  messages: ChatMessage[];
}

/** Load a conversation once; useChat owns the messages after that. */
export function useConversation(id: string, opts: { enabled?: boolean } = {}) {
  return useQuery({
    enabled: opts.enabled ?? true,
    queryKey: queryKeys.conversation(id),
    queryFn: async () => (await http.get<ConversationDetail>(`/conversations/${id}`)).data,
    retry: (count, err) => !String(errorMessage(err)).includes("not found") && count < 2,
  });
}

export function useSearch(q: string) {
  return useQuery({
    queryKey: queryKeys.search(q),
    queryFn: async ({ signal }) =>
      (await http.get<{ results: SearchHit[] }>("/search", { params: { q }, signal })).data.results,
    enabled: q.trim().length > 0,
    placeholderData: (prev) => prev,
  });
}

export function useRenameConversation() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async ({ id, title }: { id: string; title: string }) =>
      (await http.patch(`/conversations/${id}`, { title })).data,
    onMutate: async ({ id, title }) => {
      await qc.cancelQueries({ queryKey: queryKeys.conversations });
      const prev = qc.getQueryData<ConversationSummary[]>(queryKeys.conversations);
      qc.setQueryData<ConversationSummary[]>(queryKeys.conversations, (list) =>
        list?.map((c) => (c.id === id ? { ...c, title } : c)),
      );
      return { prev };
    },
    onError: (err, _vars, ctx) => {
      if (ctx?.prev) qc.setQueryData(queryKeys.conversations, ctx.prev);
      toast.error(`Rename failed: ${errorMessage(err)}`);
    },
    onSettled: () => qc.invalidateQueries({ queryKey: queryKeys.conversations }),
  });
}

export function useDeleteConversation() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (id: string) => {
      await http.delete(`/conversations/${id}`);
    },
    onMutate: async (id) => {
      await qc.cancelQueries({ queryKey: queryKeys.conversations });
      const prev = qc.getQueryData<ConversationSummary[]>(queryKeys.conversations);
      qc.setQueryData<ConversationSummary[]>(queryKeys.conversations, (list) =>
        list?.filter((c) => c.id !== id),
      );
      return { prev };
    },
    onError: (err, _id, ctx) => {
      if (ctx?.prev) qc.setQueryData(queryKeys.conversations, ctx.prev);
      toast.error(`Delete failed: ${errorMessage(err)}`);
    },
    onSettled: () => {
      qc.invalidateQueries({ queryKey: queryKeys.conversations });
      qc.invalidateQueries({ queryKey: ["search"] });
    },
  });
}
