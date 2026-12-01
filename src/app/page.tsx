import { Suspense } from "react";
import { NewChat } from "@/components/chat/new-chat";

export default function Home() {
  // NewChat creates a random conversation id, so it renders at request time.
  return (
    <Suspense fallback={null}>
      <NewChat />
    </Suspense>
  );
}
