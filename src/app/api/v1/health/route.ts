import { connection } from "next/server";

/** Liveness check used by Fly's health checks (see fly.toml). */
export async function GET() {
  await connection();
  return Response.json({ ok: true });
}
