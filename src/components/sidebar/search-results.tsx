"use client";

import Link from "next/link";
import { Fragment } from "react";
import { Skeleton } from "@/components/ui/skeleton";
import type { SearchHit } from "@/lib/api/v1/schemas";
import { cn } from "@/lib/utils";

/** Render a snippet whose matches are wrapped in «…» (from the search API). */
function Highlighted({ text }: { text: string }) {
  const parts = text.split(/(«[^»]*»)/g);
  return (
    <>
      {parts.map((p, i) =>
        p.startsWith("«") && p.endsWith("»") ? (
          <mark key={i} className="rounded-sm bg-yellow-200/70 px-0.5 text-foreground dark:bg-yellow-500/30">
            {p.slice(1, -1)}
          </mark>
        ) : (
          <Fragment key={i}>{p}</Fragment>
        ),
      )}
    </>
  );
}

export function SearchResults({
  query,
  results,
  loading,
  activeId,
}: {
  query: string;
  results: SearchHit[];
  loading: boolean;
  activeId: string | null;
}) {
  if (loading) {
    return (
      <div className="space-y-2 px-1">
        <Skeleton className="h-12 w-full" />
        <Skeleton className="h-12 w-full" />
      </div>
    );
  }
  if (!results.length) {
    return <p className="px-2 text-sm text-muted-foreground">No matches for “{query}”.</p>;
  }
  return (
    <ul className="space-y-0.5" aria-label="Search results">
      {results.map((r) => (
        <li key={r.conversationId}>
          <Link
            href={`/c/${r.conversationId}`}
            className={cn(
              "block rounded-md px-2 py-1.5 text-sm hover:bg-sidebar-accent",
              r.conversationId === activeId && "bg-sidebar-accent",
            )}
          >
            <span className="block truncate font-medium">{r.title ?? "New chat"}</span>
            {r.snippet && r.snippet !== r.title && (
              <span className="line-clamp-2 text-xs text-muted-foreground">
                <Highlighted text={r.snippet} />
              </span>
            )}
          </Link>
        </li>
      ))}
    </ul>
  );
}
