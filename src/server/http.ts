import "server-only";
import { unstable_rethrow } from "next/navigation";
import { z } from "zod";
import type { ApiError } from "@/lib/api/v1/schemas";
import { BlsDataMissingError } from "@/server/bls/db";
import { logger } from "@/server/logger";

export function jsonError(status: number, code: string, message: string, details?: unknown) {
  const body: ApiError = { error: { code, message, ...(details ? { details } : {}) } };
  return Response.json(body, { status });
}

export async function parseJson<T extends z.ZodType>(req: Request, schema: T): Promise<z.infer<T>> {
  let raw: unknown;
  try {
    raw = await req.json();
  } catch {
    throw new HttpError(400, "invalid_json", "Request body must be JSON");
  }
  const parsed = schema.safeParse(raw);
  if (!parsed.success) {
    throw new HttpError(400, "invalid_request", "Request validation failed", z.treeifyError(parsed.error));
  }
  return parsed.data;
}

export class HttpError extends Error {
  constructor(
    public status: number,
    public code: string,
    message: string,
    public details?: unknown,
  ) {
    super(message);
  }
}

/** Wrap a route handler: maps known errors to JSON responses and logs the rest. */
export function handler<A extends unknown[]>(fn: (...args: A) => Promise<Response>) {
  return async (...args: A): Promise<Response> => {
    try {
      return await fn(...args);
    } catch (err) {
      // Let Next.js internal control-flow errors (e.g. prerender bail-outs) propagate.
      unstable_rethrow(err);
      if (err instanceof HttpError) return jsonError(err.status, err.code, err.message, err.details);
      if (err instanceof BlsDataMissingError) return jsonError(503, "bls_data_missing", err.message);
      logger.error({ err }, "Unhandled API error");
      return jsonError(500, "internal_error", "Something went wrong");
    }
  };
}
