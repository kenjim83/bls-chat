import { connection } from "next/server";
import { conversationIdSchema, renameConversationRequest } from "@/lib/api/v1/schemas";
import { getAppDb } from "@/server/db/app/client";
import {
  deleteConversation,
  getConversation,
  loadMessages,
  renameConversation,
} from "@/server/db/app/repo";
import { handler, HttpError, parseJson } from "@/server/http";

type Ctx = RouteContext<"/api/v1/conversations/[id]">;

async function idFrom(ctx: Ctx) {
  const { id } = await ctx.params;
  const parsed = conversationIdSchema.safeParse(id);
  if (!parsed.success) throw new HttpError(400, "invalid_id", "Invalid conversation id");
  return parsed.data;
}

export const GET = handler(async (_req: Request, ctx: Ctx) => {
  await connection();
  const id = await idFrom(ctx);
  const db = getAppDb();
  const conversation = getConversation(db, id);
  if (!conversation) throw new HttpError(404, "not_found", "Conversation not found");
  return Response.json({ conversation, messages: loadMessages(db, id) });
});

export const PATCH = handler(async (req: Request, ctx: Ctx) => {
  const id = await idFrom(ctx);
  const { title } = await parseJson(req, renameConversationRequest);
  const db = getAppDb();
  if (!renameConversation(db, id, title)) throw new HttpError(404, "not_found", "Conversation not found");
  return Response.json({ conversation: getConversation(db, id) });
});

export const DELETE = handler(async (_req: Request, ctx: Ctx) => {
  const id = await idFrom(ctx);
  if (!deleteConversation(getAppDb(), id)) throw new HttpError(404, "not_found", "Conversation not found");
  return new Response(null, { status: 204 });
});
