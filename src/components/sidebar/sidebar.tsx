"use client";

import { MessageSquarePlusIcon, PanelLeftCloseIcon, PanelLeftOpenIcon, SearchIcon, XIcon } from "lucide-react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { ScrollArea } from "@/components/ui/scroll-area";
import { Skeleton } from "@/components/ui/skeleton";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { ThemeToggle } from "@/components/theme-toggle";
import { useConversations, useSearch } from "@/lib/queries/conversations";
import { cn } from "@/lib/utils";
import { ConversationItem } from "./conversation-item";
import { SearchResults } from "./search-results";

function useDebounced<T>(value: T, ms: number) {
  const [v, setV] = useState(value);
  useEffect(() => {
    const t = setTimeout(() => setV(value), ms);
    return () => clearTimeout(t);
  }, [value, ms]);
  return v;
}

/** Static placeholder shown while the sidebar (which reads the URL) streams in. */
export function SidebarFallback() {
  return <aside className="w-72 shrink-0 border-r bg-sidebar" aria-hidden />;
}

export function Sidebar() {
  const pathname = usePathname();
  const router = useRouter();
  const activeId = pathname.startsWith("/c/") ? decodeURIComponent(pathname.slice(3)) : null;
  const [collapsed, setCollapsed] = useState(false);
  const [query, setQuery] = useState("");
  const debounced = useDebounced(query.trim(), 250);
  const searchRef = useRef<HTMLInputElement>(null);
  const conversations = useConversations();
  const search = useSearch(debounced);

  // ⌘K / Ctrl+K: focus search. ⌘⇧O / Ctrl+Shift+O: new chat.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const mod = e.metaKey || e.ctrlKey;
      if (mod && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setCollapsed(false);
        requestAnimationFrame(() => searchRef.current?.focus());
      } else if (mod && e.shiftKey && e.key.toLowerCase() === "o") {
        e.preventDefault();
        router.push("/");
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [router]);

  if (collapsed) {
    return (
      <aside className="flex w-12 shrink-0 flex-col items-center gap-2 border-r py-3">
        <Tooltip>
          <TooltipTrigger render={<Button variant="ghost" size="icon" aria-label="Expand sidebar" onClick={() => setCollapsed(false)} />}>
            <PanelLeftOpenIcon />
          </TooltipTrigger>
          <TooltipContent side="right">Expand sidebar</TooltipContent>
        </Tooltip>
        <Tooltip>
          <TooltipTrigger render={<Button variant="ghost" size="icon" aria-label="New chat" nativeButton={false} render={<Link href="/" />} />}>
            <MessageSquarePlusIcon />
          </TooltipTrigger>
          <TooltipContent side="right">New chat (⌘⇧O)</TooltipContent>
        </Tooltip>
        <div className="mt-auto">
          <ThemeToggle side="right" />
        </div>
      </aside>
    );
  }

  return (
    <aside className="flex w-72 shrink-0 flex-col border-r bg-sidebar text-sidebar-foreground">
      <div className="flex items-center justify-between gap-2 p-3">
        <Link href="/" className="truncate text-sm font-semibold">
          BLS Labor Data Chat
        </Link>
        <div className="flex items-center">
          <ThemeToggle />
          <Button variant="ghost" size="icon" aria-label="Collapse sidebar" onClick={() => setCollapsed(true)}>
            <PanelLeftCloseIcon />
          </Button>
        </div>
      </div>
      <div className="space-y-2 px-3">
        <Button className="w-full justify-start gap-2" variant="outline" nativeButton={false} render={<Link href="/" />}>
          <MessageSquarePlusIcon />
          New chat
          <kbd className="ml-auto text-xs text-muted-foreground">⌘⇧O</kbd>
        </Button>
        <div className="relative">
          <SearchIcon className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-muted-foreground" />
          <Input
            ref={searchRef}
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={(e) => e.key === "Escape" && setQuery("")}
            placeholder="Search chats (⌘K)"
            aria-label="Search conversations"
            className="pr-8 pl-8"
          />
          {query && (
            <button
              type="button"
              aria-label="Clear search"
              onClick={() => setQuery("")}
              className="absolute top-1/2 right-2 -translate-y-1/2 text-muted-foreground hover:text-foreground"
            >
              <XIcon className="size-4" />
            </button>
          )}
        </div>
      </div>
      <ScrollArea className="mt-3 min-h-0 flex-1">
        <nav className="px-2 pb-4" aria-label="Conversations">
          {debounced ? (
            <SearchResults
              query={debounced}
              results={search.data ?? []}
              loading={search.isFetching && !search.data}
              activeId={activeId}
            />
          ) : conversations.isPending ? (
            <div className="space-y-2 px-1">
              {Array.from({ length: 6 }, (_, i) => (
                <Skeleton key={i} className="h-8 w-full" />
              ))}
            </div>
          ) : conversations.isError ? (
            <p className="px-2 text-sm text-destructive">Could not load conversations.</p>
          ) : conversations.data.length === 0 ? (
            <p className="px-2 text-sm text-muted-foreground">No conversations yet.</p>
          ) : (
            <ul className={cn("space-y-0.5")}>
              {conversations.data.map((c) => (
                <ConversationItem key={c.id} conversation={c} active={c.id === activeId} />
              ))}
            </ul>
          )}
        </nav>
      </ScrollArea>
    </aside>
  );
}
