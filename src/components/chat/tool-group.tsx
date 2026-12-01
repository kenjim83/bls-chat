"use client";

import type { ToolUIPart } from "ai";
import { ChevronRightIcon, DatabaseIcon, Loader2Icon } from "lucide-react";
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible";
import { ToolCall, toolTitle } from "./tool-call";

/** One compact, collapsible line summarising a run of consecutive tool calls. */
export function ToolGroup({ parts }: { parts: ToolUIPart[] }) {
  const running = parts.some((p) => p.state === "input-streaming" || p.state === "input-available");
  const failed = parts.filter((p) => p.state === "output-error").length;
  const last = parts[parts.length - 1];
  const summary = running ? toolTitle(last) : `Used ${parts.length} data lookup${parts.length === 1 ? "" : "s"}`;

  return (
    <Collapsible className="group/tools not-prose my-1 text-sm">
      <CollapsibleTrigger className="flex items-center gap-2 rounded-md py-1 text-muted-foreground hover:text-foreground">
        {running ? <Loader2Icon className="size-4 animate-spin" /> : <DatabaseIcon className="size-4" />}
        <span>{summary}</span>
        {failed > 0 && <span className="text-destructive">({failed} failed)</span>}
        <ChevronRightIcon className="size-4 transition-transform group-data-[open]/tools:rotate-90" />
      </CollapsibleTrigger>
      <CollapsibleContent className="mt-1 border-l pl-3">
        {parts.map((p) => (
          <ToolCall key={p.toolCallId} part={p} />
        ))}
      </CollapsibleContent>
    </Collapsible>
  );
}
