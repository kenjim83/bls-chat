"use client";

import { ArrowUpIcon, SquareIcon } from "lucide-react";
import { type FormEvent, type KeyboardEvent, useEffect, useId, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import type { ModelId } from "@/lib/models";
import { ModelPicker } from "./model-picker";

export function PromptInput({
  onSubmit,
  onStop,
  busy,
  model,
  onModelChange,
  autoFocus,
}: {
  onSubmit: (text: string) => void;
  onStop: () => void;
  busy: boolean;
  model: ModelId;
  onModelChange: (m: ModelId) => void;
  autoFocus?: boolean;
}) {
  const inputId = useId();
  const [text, setText] = useState("");
  const ref = useRef<HTMLTextAreaElement>(null);

  // Auto-grow up to ~10 lines.
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    el.style.height = "auto";
    el.style.height = `${Math.min(el.scrollHeight, 240)}px`;
  }, [text]);

  const submit = (e?: FormEvent) => {
    e?.preventDefault();
    const t = text.trim();
    if (!t || busy) return;
    onSubmit(t);
    setText("");
  };

  const onKeyDown = (e: KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
      e.preventDefault();
      submit();
    }
  };

  return (
    <form
      onSubmit={submit}
      className="rounded-2xl border bg-background shadow-sm focus-within:ring-2 focus-within:ring-ring/40"
    >
      <label htmlFor={inputId} className="sr-only">
        Ask about U.S. labor data
      </label>
      <textarea
        id={inputId}
        ref={ref}
        rows={1}
        autoFocus={autoFocus}
        value={text}
        onChange={(e) => setText(e.target.value)}
        onKeyDown={onKeyDown}
        placeholder="Ask about U.S. employment, unemployment, participation…"
        className="block max-h-60 w-full resize-none bg-transparent px-4 pt-3 pb-1 text-sm outline-none placeholder:text-muted-foreground"
      />
      <div className="flex items-center justify-between gap-2 p-2">
        <ModelPicker value={model} onChange={onModelChange} />
        {busy ? (
          <Button type="button" size="icon" variant="secondary" onClick={onStop} aria-label="Stop generating">
            <SquareIcon className="fill-current" />
          </Button>
        ) : (
          <Button type="submit" size="icon" disabled={!text.trim()} aria-label="Send message">
            <ArrowUpIcon />
          </Button>
        )}
      </div>
    </form>
  );
}
