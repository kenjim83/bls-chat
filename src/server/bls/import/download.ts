import { createWriteStream, existsSync, mkdirSync, readFileSync, renameSync, statSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { Readable } from "node:stream";
import { pipeline } from "node:stream/promises";
import { ALL_FILES, BLS_BASE_URL } from "../files";

export interface DownloadOptions {
  rawDir: string;
  contactEmail: string;
  force?: boolean;
  log?: (msg: string) => void;
}

interface RemoteMeta {
  lastModified: string | null;
  /** Size of the file on disk after download (decompressed). */
  size: number;
}

/**
 * Download every ln.* file into rawDir. BLS requires a User-Agent that includes a
 * contact email; without one it answers "Access Denied". Files whose remote size and
 * Last-Modified match the previous download are skipped.
 */
export async function downloadBlsFiles(opts: DownloadOptions): Promise<Record<string, string>> {
  const log = opts.log ?? (() => {});
  mkdirSync(opts.rawDir, { recursive: true });
  const metaPath = join(opts.rawDir, ".download-meta.json");
  const previous: Record<string, RemoteMeta> = existsSync(metaPath)
    ? JSON.parse(readFileSync(metaPath, "utf8"))
    : {};
  const headers = {
    "User-Agent": `bls-chat-local/1.0 (${opts.contactEmail})`,
    Accept: "text/plain,*/*",
  };
  const current: Record<string, RemoteMeta> = { ...previous };

  for (const name of ALL_FILES) {
    const url = BLS_BASE_URL + name;
    const head = await fetch(url, { method: "HEAD", headers });
    assertOk(head, url);
    const lastModified = head.headers.get("last-modified");
    const dest = join(opts.rawDir, name);
    const prev = previous[name];
    if (
      !opts.force &&
      existsSync(dest) &&
      prev &&
      lastModified !== null &&
      prev.lastModified === lastModified &&
      statSync(dest).size === prev.size
    ) {
      log(`  ${name}: unchanged, skipped`);
      continue;
    }

    const res = await fetch(url, { headers });
    assertOk(res, url);
    if (!res.body) throw new Error(`Empty body for ${url}`);
    const tmp = `${dest}.part`;
    await pipeline(Readable.fromWeb(res.body as import("node:stream/web").ReadableStream), createWriteStream(tmp));
    const size = statSync(tmp).size;
    // fetch transparently decompresses gzip, so Content-Length only matches unencoded responses.
    const expected = res.headers.get("content-encoding") ? null : res.headers.get("content-length");
    if (expected !== null && size !== Number(expected)) {
      throw new Error(`${name}: downloaded ${size} bytes, expected ${expected}`);
    }
    renameSync(tmp, dest);
    current[name] = { lastModified: res.headers.get("last-modified") ?? lastModified, size };
    // Save progress after every file so a failure doesn't force re-downloading large files.
    writeFileSync(metaPath, JSON.stringify(current, null, 2));
    log(`  ${name}: ${(size / 1e6).toFixed(1)} MB`);
  }
  return Object.fromEntries(
    Object.entries(current).map(([k, v]) => [k, v.lastModified ?? "unknown"]),
  );
}

function assertOk(res: Response, url: string) {
  if (res.ok) return;
  const hint =
    res.status === 403
      ? " (BLS blocked the request; check BLS_CONTACT_EMAIL is a real address)"
      : "";
  throw new Error(`GET ${url} failed: ${res.status} ${res.statusText}${hint}`);
}
