import { connection } from "next/server";
import { DEFAULT_MODEL } from "@/lib/models";
import { handler } from "@/server/http";
import { getModelInfo } from "@/server/openrouter/models";

export const GET = handler(async () => {
  await connection();
  return Response.json({ models: await getModelInfo(), defaultModel: DEFAULT_MODEL });
});
