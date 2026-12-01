/**
 * Download the BLS LN (CPS labor force) database and build data/bls.db.
 *
 *   npm run bls:import              download changed files, then build
 *   npm run bls:import -- --skip-download   rebuild from files already in data/raw/ln
 *   npm run bls:import -- --force           re-download everything
 */
import { mkdirSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { z } from "zod";
import { buildBlsDb } from "../src/server/bls/import/build";
import { downloadBlsFiles } from "../src/server/bls/import/download";

const args = new Set(process.argv.slice(2));
const skipDownload = args.has("--skip-download");

const env = z
  .object({
    BLS_CONTACT_EMAIL: skipDownload
      ? z.string().optional()
      : z.email("Set BLS_CONTACT_EMAIL in .env (BLS requires a contact email for downloads)"),
    BLS_DB_PATH: z.string().default("./data/bls.db"),
    BLS_RAW_DIR: z.string().default("./data/raw/ln"),
  })
  .parse({
    BLS_CONTACT_EMAIL: process.env.BLS_CONTACT_EMAIL || undefined,
    BLS_DB_PATH: process.env.BLS_DB_PATH || undefined,
    BLS_RAW_DIR: process.env.BLS_RAW_DIR || undefined,
  });

const log = (msg: string) => console.log(`[bls-import] ${msg}`);

async function main() {
  const rawDir = resolve(env.BLS_RAW_DIR);
  const outPath = resolve(env.BLS_DB_PATH);
  mkdirSync(dirname(outPath), { recursive: true });

  let sourceInfo: Record<string, string> = {};
  if (!skipDownload) {
    log(`Downloading to ${rawDir}`);
    sourceInfo = await downloadBlsFiles({
      rawDir,
      contactEmail: env.BLS_CONTACT_EMAIL!,
      force: args.has("--force"),
      log,
    });
  }

  log(`Building ${outPath}`);
  const summary = await buildBlsDb({ rawDir, outPath, sourceInfo, log });
  log(
    `Done in ${summary.seconds}s: ${summary.series.toLocaleString()} series, ` +
      `${summary.observations.toLocaleString()} observations, ` +
      `${summary.standardErrors.toLocaleString()} standard errors, ${summary.dimensions} dimension values`,
  );
}

main().catch((err) => {
  console.error(`[bls-import] ${err instanceof Error ? err.message : err}`);
  process.exit(1);
});
