"use client";

import Link from "next/link";
import { useState } from "react";
import { getLiveChat } from "@/lib/chat-instances";
import { Skeleton } from "@/components/ui/skeleton";
import { errorMessage } from "@/lib/http";
import { useConversation } from "@/lib/queries/conversations";
import { Chat } from "./chat";

export function ChatSkeleton() {
  return (
    <div className="mx-auto w-full max-w-3xl space-y-4 p-6">
      <Skeleton className="ml-auto h-10 w-1/2" />
      <Skeleton className="h-24 w-full" />
      <Skeleton className="ml-auto h-10 w-1/3" />
      <Skeleton className="h-32 w-full" />
    </div>
  );
}

export function ExistingChat({ id }: { id: string }) {
  // A chat started on the new-chat page is still streaming; continue with that instance.
  const [live] = useState(() => getLiveChat(id));
  const { data, isPending, isError, error } = useConversation(id, { enabled: !live });
  if (live) return <Chat key={id} id={id} chat={live} />;
  if (isPending) return <ChatSkeleton />;
  if (isError) {
    return (
      <div className="flex h-full flex-col items-center justify-center gap-2 p-6 text-center">
        <p className="font-medium">Couldn’t open this conversation</p>
        <p className="text-sm text-muted-foreground">{errorMessage(error)}</p>
        <Link href="/" className="text-sm underline underline-offset-4">
          Start a new chat
        </Link>
      </div>
    );
  }
  return (
    <Chat
      key={id}
      id={id}
      initialMessages={data.messages}
      initialModel={data.conversation.model}
    />
  );
}
