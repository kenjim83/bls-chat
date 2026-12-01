import Database from "better-sqlite3";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { buildBlsDb } from "@/server/bls/import/build";

export const FIXTURE_DIR = join(__dirname, "..", "fixtures", "bls");

/** Build a bls.db from the fixture files into a temp dir and open it read-only. */
export async function buildFixtureDb() {
  const dir = mkdtempSync(join(tmpdir(), "bls-test-"));
  const outPath = join(dir, "bls.db");
  const summary = await buildBlsDb({ rawDir: FIXTURE_DIR, outPath });
  const db = new Database(outPath, { readonly: true });
  return { db, summary, outPath };
}
