"use client";

import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { isModelId, type ModelId } from "@/lib/models";
import { useModels } from "@/lib/queries/models";

const fmtPrice = (p: number | null) => (p === null ? "?" : p < 0.1 ? p.toFixed(3) : p.toFixed(2));

export function ModelPicker({ value, onChange }: { value: ModelId; onChange: (m: ModelId) => void }) {
  const { data: models = [] } = useModels();
  const items = models.map((m) => ({ value: m.id, label: m.label }));

  return (
    <Select
      items={items}
      value={value}
      onValueChange={(v) => {
        if (typeof v === "string" && isModelId(v)) onChange(v);
      }}
    >
      <SelectTrigger size="sm" aria-label="Model" className="border-none shadow-none">
        <SelectValue />
      </SelectTrigger>
      <SelectContent alignItemWithTrigger={false} className="min-w-72">
        {models.map((m) => (
          <SelectItem key={m.id} value={m.id}>
            <div className="flex w-full flex-col">
              <span>{m.label}</span>
              <span className="text-xs text-muted-foreground">
                {m.id}
                {m.promptPrice !== null &&
                  ` · $${fmtPrice(m.promptPrice)} / $${fmtPrice(m.completionPrice)} per 1M`}
              </span>
            </div>
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}
