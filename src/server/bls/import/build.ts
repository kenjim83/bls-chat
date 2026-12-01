import Database from "better-sqlite3";
import { existsSync, mkdirSync, renameSync, rmSync } from "node:fs";
import { join } from "node:path";
import { ASPECT_FILE, DATA_FILE, MAPPING_FILES, SERIES_FILE } from "../files";
import { parseValue, readHeader, readTsv } from "./tsv";

export interface BuildOptions {
  /** Directory holding the raw ln.* files. */
  rawDir: string;
  /** Final database path; the build writes `<out>.tmp` and renames on success. */
  outPath: string;
  /** Source description stored in import_meta (e.g. Last-Modified dates). */
  sourceInfo?: Record<string, string>;
  log?: (msg: string) => void;
}

export interface BuildSummary {
  dimensions: number;
  series: number;
  observations: number;
  standardErrors: number;
  seconds: number;
}

const BATCH = 50_000;
const SAFE_IDENT = /^[a-z][a-z0-9_]*$/;

/** Build bls.db from raw files. Atomic: the previous bls.db stays until the new one is complete. */
export async function buildBlsDb(opts: BuildOptions): Promise<BuildSummary> {
  const log = opts.log ?? (() => {});
  const started = Date.now();
  const tmpPath = `${opts.outPath}.tmp`;
  for (const p of [tmpPath, `${tmpPath}-wal`, `${tmpPath}-shm`]) rmSync(p, { force: true });
  if (process.env.SQLITE_TMPDIR) mkdirSync(process.env.SQLITE_TMPDIR, { recursive: true });

  const db = new Database(tmpPath);
  try {
    db.pragma("journal_mode = OFF");
    db.pragma("synchronous = OFF");
    // Page cache for the build; lower BLS_IMPORT_CACHE_MB on small machines. With a small
    // cache, temp data (index sorts, VACUUM's copy of the whole db) goes to disk instead of
    // RAM; point SQLITE_TMPDIR at a volume with space for about one extra copy of bls.db.
    const cacheMb = Number(process.env.BLS_IMPORT_CACHE_MB ?? 512);
    db.pragma(`cache_size = -${cacheMb * 1000}`);
    db.pragma(`temp_store = ${cacheMb >= 512 ? "MEMORY" : "FILE"}`);

    const dimensions = await importDimensions(db, opts.rawDir, log);
    const { series, dimColumns } = await importSeries(db, opts.rawDir, log);
    const observations = await importObservations(db, join(opts.rawDir, DATA_FILE), "observation", log);
    const aspectPath = join(opts.rawDir, ASPECT_FILE);
    const standardErrors = existsSync(aspectPath)
      ? await importObservations(db, aspectPath, "standard_error", log)
      : 0;

    log("Creating indexes and search index…");
    for (const col of dimColumns) {
      db.exec(`CREATE INDEX series_${col}_idx ON series(${col})`);
    }
    db.exec(`CREATE INDEX series_seasonal_periodicity_idx ON series(seasonal, periodicity)`);
    buildSeriesFts(db);

    const summary: BuildSummary = {
      dimensions,
      series,
      observations,
      standardErrors,
      seconds: Math.round((Date.now() - started) / 1000),
    };
    const meta = db.prepare(`INSERT OR REPLACE INTO import_meta (key, value) VALUES (?, ?)`);
    meta.run("imported_at", new Date().toISOString());
    meta.run("summary", JSON.stringify(summary));
    meta.run("dimension_columns", JSON.stringify(dimColumns));
    meta.run("source", JSON.stringify(opts.sourceInfo ?? {}));
    meta.run("latest_period", latestPeriod(db));

    log("Analyzing and compacting…");
    db.exec("ANALYZE");
    db.exec("VACUUM");
    db.close();
    renameSync(tmpPath, opts.outPath);
    return summary;
  } catch (err) {
    if (db.open) db.close();
    rmSync(tmpPath, { force: true });
    throw err;
  }
}

function createBaseTables(db: Database.Database) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS dimension (
      dimension TEXT NOT NULL,
      code      TEXT NOT NULL,
      text      TEXT NOT NULL,
      extra     TEXT,
      PRIMARY KEY (dimension, code)
    ) WITHOUT ROWID;
    CREATE TABLE IF NOT EXISTS import_meta (key TEXT PRIMARY KEY, value TEXT) WITHOUT ROWID;
  `);
}

async function importDimensions(db: Database.Database, rawDir: string, log: (m: string) => void) {
  createBaseTables(db);
  const insert = db.prepare(
    `INSERT OR REPLACE INTO dimension (dimension, code, text, extra) VALUES (?, ?, ?, ?)`,
  );
  let count = 0;
  for (const name of MAPPING_FILES) {
    const path = join(rawDir, `ln.${name}`);
    if (!existsSync(path)) {
      log(`  (missing ln.${name}, skipped)`);
      continue;
    }
    const rows: [string, string, string | null][] = [];
    for await (const { header, fields } of readTsv(path)) {
      const codeIdx = Math.max(0, header.indexOf(`${name}_code`));
      const textIdx = header.indexOf(`${name}_text`) >= 0 ? header.indexOf(`${name}_text`) : 1;
      const extra: Record<string, string> = {};
      header.forEach((h, i) => {
        if (i !== codeIdx && i !== textIdx && fields[i]) extra[h] = fields[i];
      });
      rows.push([
        fields[codeIdx] ?? "",
        fields[textIdx] ?? "",
        Object.keys(extra).length ? JSON.stringify(extra) : null,
      ]);
    }
    db.transaction(() => {
      for (const [code, text, extra] of rows) insert.run(name, code, text, extra);
    })();
    count += rows.length;
  }
  log(`Imported ${count} dimension values from ${MAPPING_FILES.length} mapping files`);
  return count;
}

async function importSeries(db: Database.Database, rawDir: string, log: (m: string) => void) {
  const path = join(rawDir, SERIES_FILE);
  const header = await readHeader(path);
  const col = (name: string) => header.indexOf(name);
  const idIdx = col("series_id");
  const titleIdx = col("series_title");
  if (idIdx < 0 || titleIdx < 0) {
    throw new Error(`Unexpected ln.series header: ${header.join(", ")}`);
  }

  // Every "<dim>_code" column except footnote codes is a dimension. Periodicity and
  // seasonal get dedicated columns.
  const dimColumns = header.filter(
    (h) => h.endsWith("_code") && h !== "footnote_codes" && h !== "periodicity_code" && SAFE_IDENT.test(h),
  );
  const seasonalIdx = col("seasonal") >= 0 ? col("seasonal") : col("seasonal_code");
  const periodicityIdx = col("periodicity_code");
  const footnoteIdx = col("footnote_codes");

  db.exec(`
    CREATE TABLE series (
      series_id    TEXT PRIMARY KEY,
      title        TEXT NOT NULL,
      seasonal     TEXT NOT NULL,
      periodicity  TEXT,
      footnotes    TEXT,
      begin_year   INTEGER,
      begin_period TEXT,
      end_year     INTEGER,
      end_period   TEXT,
      dims         TEXT NOT NULL,
      -- How many attributes narrow the population (codes that aren't all zeros, i.e. not "all ...").
      -- Used to rank broad headline series above narrow breakdowns.
      specificity  INTEGER NOT NULL
      ${dimColumns.map((c) => `, ${c} TEXT`).join("")}
    ) WITHOUT ROWID;
  `);
  const cols = [
    "series_id", "title", "seasonal", "periodicity", "footnotes",
    "begin_year", "begin_period", "end_year", "end_period", "dims", "specificity", ...dimColumns,
  ];
  const insert = db.prepare(
    `INSERT INTO series (${cols.join(",")}) VALUES (${cols.map(() => "?").join(",")})`,
  );

  let batch: unknown[][] = [];
  let count = 0;
  const flush = db.transaction((rows: unknown[][]) => {
    for (const r of rows) insert.run(r);
  });
  for await (const { fields } of readTsv(path)) {
    const id = fields[idIdx];
    if (!id) continue;
    const dims: Record<string, string> = {};
    for (const c of dimColumns) dims[c.replace(/_code$/, "")] = fields[col(c)] ?? "";
    const seasonal = seasonalIdx >= 0 && fields[seasonalIdx] ? fields[seasonalIdx] : id.startsWith("LNS") ? "S" : "U";
    batch.push([
      id,
      fields[titleIdx] ?? id,
      seasonal,
      periodicityIdx >= 0 ? fields[periodicityIdx] || null : null,
      footnoteIdx >= 0 ? fields[footnoteIdx] || null : null,
      toInt(fields[col("begin_year")]),
      fields[col("begin_period")] || null,
      toInt(fields[col("end_year")]),
      fields[col("end_period")] || null,
      JSON.stringify(dims),
      specificityOf(dims),
      ...dimColumns.map((c) => fields[col(c)] ?? null),
    ]);
    if (batch.length >= BATCH) {
      flush(batch);
      count += batch.length;
      batch = [];
    }
  }
  flush(batch);
  count += batch.length;
  log(`Imported ${count.toLocaleString()} series (${dimColumns.length} dimension columns)`);
  return { series: count, dimColumns };
}

async function importObservations(
  db: Database.Database,
  path: string,
  table: "observation" | "standard_error",
  log: (m: string) => void,
) {
  db.exec(`
    CREATE TABLE ${table} (
      series_id TEXT NOT NULL,
      year      INTEGER NOT NULL,
      period    TEXT NOT NULL,
      value     REAL,
      footnotes TEXT,
      PRIMARY KEY (series_id, year, period)
    ) WITHOUT ROWID;
  `);
  const header = await readHeader(path);
  const idx = (n: string) => header.indexOf(n);
  const [iId, iYear, iPeriod, iValue] = ["series_id", "year", "period", "value"].map(idx);
  const iFoot = idx("footnote_codes") >= 0 ? idx("footnote_codes") : idx("footnote_code");
  if ([iId, iYear, iPeriod, iValue].some((i) => i < 0)) {
    throw new Error(`Unexpected ${path} header: ${header.join(", ")}`);
  }

  // OR REPLACE: tolerate an occasional duplicate key instead of aborting a long import.
  const insert = db.prepare(
    `INSERT OR REPLACE INTO ${table} (series_id, year, period, value, footnotes) VALUES (?, ?, ?, ?, ?)`,
  );
  const flush = db.transaction((rows: unknown[][]) => {
    for (const r of rows) insert.run(r);
  });
  let batch: unknown[][] = [];
  let count = 0;
  let lastLog = Date.now();
  for await (const { fields } of readTsv(path)) {
    batch.push([
      fields[iId],
      Number(fields[iYear]),
      fields[iPeriod],
      parseValue(fields[iValue]),
      iFoot >= 0 ? fields[iFoot] || null : null,
    ]);
    if (batch.length >= BATCH) {
      flush(batch);
      count += batch.length;
      batch = [];
      if (Date.now() - lastLog > 5000) {
        log(`  ${table}: ${count.toLocaleString()} rows…`);
        lastLog = Date.now();
      }
    }
  }
  flush(batch);
  count += batch.length;
  log(`Imported ${count.toLocaleString()} ${table} rows`);
  return count;
}

/** Full-text index over series titles plus the human-readable text of their dimension codes. */
function buildSeriesFts(db: Database.Database) {
  db.exec(`
    CREATE VIRTUAL TABLE series_fts USING fts5(
      series_id UNINDEXED, title, dims_text, tokenize = 'porter unicode61'
    );
  `);
  const lookup = new Map<string, string>();
  for (const r of db.prepare(`SELECT dimension, code, text FROM dimension`).all() as {
    dimension: string;
    code: string;
    text: string;
  }[]) {
    lookup.set(`${r.dimension}:${r.code}`, r.text);
  }
  const insert = db.prepare(`INSERT INTO series_fts (series_id, title, dims_text) VALUES (?, ?, ?)`);
  const rows = db.prepare(`SELECT series_id, title, dims FROM series`).iterate() as Iterable<{
    series_id: string;
    title: string;
    dims: string;
  }>;
  const all: [string, string, string][] = [];
  for (const r of rows) {
    const dims = JSON.parse(r.dims) as Record<string, string>;
    const texts = Object.entries(dims)
      .map(([d, code]) => lookup.get(`${d}:${code}`))
      .filter(Boolean);
    all.push([r.series_id, r.title, texts.join(" | ")]);
  }
  db.transaction(() => {
    for (const r of all) insert.run(r);
  })();
}

function latestPeriod(db: Database.Database): string {
  const r = db
    .prepare(
      `SELECT year, period FROM observation WHERE series_id = 'LNS14000000' ORDER BY year DESC, period DESC LIMIT 1`,
    )
    .get() as { year: number; period: string } | undefined;
  return r ? `${r.year} ${r.period}` : "";
}

/** Count attribute codes that narrow the population. BLS uses all-zero codes for "all". */
export function specificityOf(dims: Record<string, string>): number {
  return Object.entries(dims).filter(([dim, code]) => dim !== "lfst" && code !== "" && !/^0+$/.test(code)).length;
}

function toInt(v: string | undefined): number | null {
  if (!v) return null;
  const n = Number(v);
  return Number.isInteger(n) ? n : null;
}
