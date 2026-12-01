import { randomUUID } from "node:crypto";
import { connection } from "next/server";
import { createConversationRequest } from "@/lib/api/v1/schemas";
import { getAppDb } from "@/server/db/app/client";
import { createConversation, listConversations } from "@/server/db/app/repo";
import { handler, parseJson } from "@/server/http";

export const GET = handler(async () => {
  await connection();
  return Response.json({ conversations: listConversations(getAppDb()) });
});

export const POST = handler(async (req: Request) => {
  const body = await parseJson(req, createConversationRequest);
  const conversation = createConversation(getAppDb(), {
    id: body.id ?? randomUUID(),
    model: body.model,
    title: body.title,
  });
  return Response.json({ conversation }, { status: 201 });
});
