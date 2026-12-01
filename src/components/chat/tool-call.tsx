"use client";

import type { ToolUIPart } from "ai";
import { Tool, ToolContent, ToolHeader, ToolInput, ToolOutput } from "@/components/ai-elements/tool";

const TOOL_TITLES: Record<string, (input: Record<string, unknown> | undefined) => string> = {
  search_series: (i) => `Searched series${i?.query ? `: “${i.query}”` : ""}`,
  list_dimension_values: (i) => (i?.dimension ? `Listed ${i.dimension} codes` : "Listed dimensions"),
  get_series_info: (i) => `Looked up ${count(i?.series_ids)} series`,
  get_observations: (i) => `Fetched data for ${count(i?.series_ids)} series`,
  compute_stats: (i) => `Computed stats for ${i?.series_id ?? "series"}`,
  show_chart: (i) => `Built chart${i?.title ? `: ${i.title}` : ""}`,
};

function count(v: unknown) {
  return Array.isArray(v) ? v.length : 1;
}

export function toolTitle(part: ToolUIPart): string {
  const name = part.type.replace(/^tool-/, "");
  return TOOL_TITLES[name]?.(part.input as Record<string, unknown> | undefined) ?? name;
}

/** Collapsible view of one tool call with its parameters and result (collapsed by default). */
export function ToolCall({ part }: { part: ToolUIPart }) {
  const title = toolTitle(part);
  const output = part.state === "output-available" ? part.output : undefined;
  const toolError =
    output && typeof output === "object" && "error" in (output as object)
      ? String((output as { error: unknown }).error)
      : undefined;

  return (
    <Tool className="mb-2">
      <ToolHeader title={title} type={part.type} state={toolError ? "output-error" : part.state} />
      <ToolContent>
        <ToolInput input={part.input} />
        {(part.state === "output-available" || part.state === "output-error") && (
          <ToolOutput
            output={toolError ? undefined : <pre className="max-h-64 overflow-auto p-3 text-xs">{JSON.stringify(output, null, 2)}</pre>}
            errorText={toolError ?? part.errorText}
          />
        )}
      </ToolContent>
    </Tool>
  );
}
