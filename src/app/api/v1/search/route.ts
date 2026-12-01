import { connection, type NextRequest } from "next/server";
import { getAppDb } from "@/server/db/app/client";
import { searchConversations } from "@/server/db/app/repo";
import { handler, HttpError } from "@/server/http";

export const GET = handler(async (req: NextRequest) => {
  await connection();
  const q = req.nextUrl.searchParams.get("q")?.trim() ?? "";
  if (q.length > 200) throw new HttpError(400, "invalid_query", "Query too long");
  return Response.json({ results: q ? searchConversations(getAppDb(), q) : [] });
});
