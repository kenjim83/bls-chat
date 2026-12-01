import axios, { AxiosError } from "axios";
import { API_BASE, type ApiError } from "@/lib/api/v1/schemas";

/** Axios client for /api/v1 (everything except the chat stream, which useChat handles). */
export const http = axios.create({
  baseURL: API_BASE,
  headers: { "Content-Type": "application/json" },
  timeout: 15_000,
});

/** Human-readable message from an API/network error. */
export function errorMessage(err: unknown): string {
  if (err instanceof AxiosError) {
    const data = err.response?.data as ApiError | undefined;
    return data?.error?.message ?? err.message;
  }
  return err instanceof Error ? err.message : "Something went wrong";
}
