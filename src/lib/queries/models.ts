"use client";

import { useQuery } from "@tanstack/react-query";
import type { ModelInfo } from "@/lib/api/v1/schemas";
import { http } from "@/lib/http";
import { MODELS } from "@/lib/models";
import { queryKeys } from "./keys";

const fallback: ModelInfo[] = MODELS.map((m) => ({
  id: m.id,
  label: m.label,
  contextLength: null,
  promptPrice: null,
  completionPrice: null,
}));

export function useModels() {
  return useQuery({
    queryKey: queryKeys.models,
    queryFn: async () => (await http.get<{ models: ModelInfo[] }>("/models")).data.models,
    staleTime: 60 * 60 * 1000,
    placeholderData: fallback,
  });
}
