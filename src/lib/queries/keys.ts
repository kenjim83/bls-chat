export const queryKeys = {
  conversations: ["conversations"] as const,
  conversation: (id: string) => ["conversation", id] as const,
  search: (q: string) => ["search", q] as const,
  models: ["models"] as const,
};
