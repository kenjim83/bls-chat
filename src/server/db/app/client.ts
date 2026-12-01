import "server-only";
import { resolve } from "node:path";
import { env } from "@/lib/env";
import { openAppDb } from "./open";
import type { AppDb } from "./repo";

const globalForApp = globalThis as unknown as { appDb?: AppDb };

/** Shared app.db handle (survives hot reloads in dev). */
export function getAppDb(): AppDb {
  if (!globalForApp.appDb) globalForApp.appDb = openAppDb(resolve(env.APP_DB_PATH)).db;
  return globalForApp.appDb;
}
