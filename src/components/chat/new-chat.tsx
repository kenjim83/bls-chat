"use client";

import { useQueryClient } from "@tanstack/react-query";
import { useRouter } from "next/navigation";
import { useState, useSyncExternalStore } from "react";
import { startConversation } from "@/lib/chat-instances";
import { Chat } from "./chat";

const noopSubscribe = () => () => {};

/** true on the client after hydration, false during server rendering. */
function useIsClient() {
  return useSyncExternalStore(noopSubscribe, () => true, () => false);
}

/**
 * A fresh chat at "/". The first message starts the conversation on a shared chat instance
 * and navigates to /c/<id>, which picks up the live stream. Rendered only on the client
 * because it creates a random id and reads the last-used model from localStorage.
 */
export function NewChat() {
  const isClient = useIsClient();
  const router = useRouter();
  const queryClient = useQueryClient();
  const [id, setId] = useState(() => crypto.randomUUID());

  if (!isClient) return null;
  return (
    <Chat
      key={id}
      id={id}
      onStartConversation={(text, model) => {
        startConversation(id, text, model, queryClient);
        router.push(`/c/${id}`);
        // Next keeps "/" mounted in the background; make it a fresh chat for next time.
        setId(crypto.randomUUID());
      }}
    />
  );
}
