"use client";

import { BarChart3Icon } from "lucide-react";

const EXAMPLES = [
  "What was the unemployment rate in April 2020, and how fast did it recover?",
  "Compare labor force participation for men and women aged 25–54 since 2000.",
  "How does unemployment differ by educational attainment over the last 10 years?",
  "Chart the unemployment rate for Black and White workers since 1972.",
];

export function EmptyState({ onPick }: { onPick: (text: string) => void }) {
  return (
    <div className="mx-auto w-full max-w-2xl text-center">
      <BarChart3Icon className="mx-auto mb-4 size-10 text-muted-foreground" />
      <h1 className="text-2xl font-semibold tracking-tight">U.S. labor data, explained</h1>
      <p className="mt-2 text-sm text-muted-foreground">
        Ask about employment, unemployment and labor force participation from the BLS Current
        Population Survey.
      </p>
      <div className="mt-6 grid gap-2 sm:grid-cols-2">
        {EXAMPLES.map((q) => (
          <button
            key={q}
            type="button"
            onClick={() => onPick(q)}
            className="rounded-xl border p-3 text-left text-sm transition-colors hover:bg-accent"
          >
            {q}
          </button>
        ))}
      </div>
    </div>
  );
}
