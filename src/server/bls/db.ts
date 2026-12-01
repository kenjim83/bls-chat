import "server-only";
import Database from "better-sqlite3";
import { existsSync, statSync } from "node:fs";
import { resolve } from "node:path";
import { env } from "@/lib/env";

export class BlsDataMissingError extends Error {
  constructor(path: string) {
    super(`BLS database not found at ${path}. Run \`npm run bls:import\` first.`);
    this.name = "BlsDataMissingError";
  }
}

interface Handle {
  db: Database.Database;
  ino: number;
  mtimeMs: number;
}

const globalForBls = globalThis as unknown as { blsHandle?: Handle };

/**
 * Read-only handle to bls.db, shared across requests and dev hot reloads. The importer
 * replaces the file atomically, so if the file on disk changes (new inode or mtime) the
 * old handle is closed and the new database opened.
 */
export function getBlsDb(): Database.Database {
  const path = resolve(env.BLS_DB_PATH);
  if (!existsSync(path)) throw new BlsDataMissingError(path);
  const { ino, mtimeMs } = statSync(path);
  const current = globalForBls.blsHandle;
  if (current?.db.open && current.ino === ino && current.mtimeMs === mtimeMs) return current.db;

  current?.db.close();
  const db = new Database(path, { readonly: true, fileMustExist: true });
  db.pragma("query_only = ON");
  db.pragma("cache_size = -128000");
  db.pragma("mmap_size = 1073741824");
  globalForBls.blsHandle = { db, ino, mtimeMs };
  return db;
}
