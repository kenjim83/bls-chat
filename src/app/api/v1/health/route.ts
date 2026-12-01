import { connection } from "next/server";

/** Liveness check for the Fly proxy. Public (excluded from Basic Auth in src/proxy.ts). */
export async function GET() {
  await connection();
  return Response.json({ ok: true });
}
