import { Suspense } from "react";
import { ChatSkeleton, ExistingChat } from "@/components/chat/existing-chat";

export default function ConversationPage({ params }: PageProps<"/c/[id]">) {
  return (
    <Suspense fallback={<ChatSkeleton />}>
      <ConversationLoader params={params} />
    </Suspense>
  );
}

async function ConversationLoader({ params }: { params: PageProps<"/c/[id]">["params"] }) {
  const { id } = await params;
  return <ExistingChat id={id} />;
}
