"use client";

import { MoreHorizontalIcon, PencilIcon, Trash2Icon } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useRef, useState } from "react";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Input } from "@/components/ui/input";
import type { ConversationSummary } from "@/lib/api/v1/schemas";
import { useDeleteConversation, useRenameConversation } from "@/lib/queries/conversations";
import { cn } from "@/lib/utils";

export function ConversationItem({
  conversation,
  active,
}: {
  conversation: ConversationSummary;
  active: boolean;
}) {
  const router = useRouter();
  const rename = useRenameConversation();
  const remove = useDeleteConversation();
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState("");
  const [confirmOpen, setConfirmOpen] = useState(false);
  // When "Rename" is chosen, keep focus in the title input instead of returning it to the menu trigger.
  const renaming = useRef(false);
  const title = conversation.title ?? "New chat";

  const commit = () => {
    renaming.current = false;
    const next = draft.trim();
    setEditing(false);
    if (next && next !== conversation.title) rename.mutate({ id: conversation.id, title: next });
  };

  if (editing) {
    return (
      <li className="px-1 py-0.5">
        <Input
          autoFocus
          value={draft}
          aria-label="Conversation title"
          maxLength={200}
          onChange={(e) => setDraft(e.target.value)}
          onFocus={(e) => e.currentTarget.select()}
          onBlur={commit}
          onKeyDown={(e) => {
            if (e.key === "Enter") commit();
            if (e.key === "Escape") {
              renaming.current = false;
              setEditing(false);
            }
          }}
          className="h-8"
        />
      </li>
    );
  }

  return (
    <li
      className={cn(
        "group relative flex items-center rounded-md text-sm hover:bg-sidebar-accent",
        active && "bg-sidebar-accent font-medium",
      )}
    >
      <Link
        href={`/c/${conversation.id}`}
        className="min-w-0 flex-1 truncate px-2 py-1.5"
        aria-current={active ? "page" : undefined}
        title={title}
        onDoubleClick={() => {
          setDraft(conversation.title ?? "");
          setEditing(true);
        }}
      >
        {title}
      </Link>
      <DropdownMenu>
        <DropdownMenuTrigger
          render={
            <Button
              variant="ghost"
              size="icon-sm"
              aria-label={`Actions for ${title}`}
              className="mr-1 opacity-0 group-hover:opacity-100 focus-visible:opacity-100 data-[popup-open]:opacity-100"
            />
          }
        >
          <MoreHorizontalIcon />
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" finalFocus={() => !renaming.current}>
          <DropdownMenuItem
            onClick={() => {
              renaming.current = true;
              setDraft(conversation.title ?? "");
              setEditing(true);
            }}
          >
            <PencilIcon /> Rename
          </DropdownMenuItem>
          <DropdownMenuItem variant="destructive" onClick={() => setConfirmOpen(true)}>
            <Trash2Icon /> Delete
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
      <AlertDialog open={confirmOpen} onOpenChange={setConfirmOpen}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Delete this conversation?</AlertDialogTitle>
            <AlertDialogDescription>
              “{title}” and all its messages will be permanently deleted.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction
              variant="destructive"
              onClick={() => {
                setConfirmOpen(false);
                // Leave the page first: the optimistic update unmounts this item right away,
                // so a per-call onSuccess callback would never run.
                if (active) router.push("/");
                remove.mutate(conversation.id);
              }}
            >
              Delete
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </li>
  );
}
