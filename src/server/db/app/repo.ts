import type { UIMessage } from "ai";
import { and, desc, eq, inArray, sql } from "drizzle-orm";
import type { BetterSQLite3Database } from "drizzle-orm/better-sqlite3";
import * as schema from "./schema";
import { conversations, messages } from "./schema";

export type AppDb = BetterSQLite3Database<typeof schema>;

export interface ConversationSummary {
  id: string;
  title: string | null;
  model: string;
  updatedAt: number;
}

export function listConversations(db: AppDb, limit = 200): ConversationSummary[] {
  return db
    .select({
      id: conversations.id,
      title: conversations.title,
      model: conversations.model,
      updatedAt: conversations.updatedAt,
    })
    .from(conversations)
    .orderBy(desc(conversations.updatedAt))
    .limit(limit)
    .all()
    .map((c) => ({ ...c, updatedAt: c.updatedAt.getTime() }));
}

export function getConversation(db: AppDb, id: string) {
  const conv = db.select().from(conversations).where(eq(conversations.id, id)).get();
  if (!conv) return null;
  return { ...conv, createdAt: conv.createdAt.getTime(), updatedAt: conv.updatedAt.getTime() };
}

export function createConversation(db: AppDb, input: { id: string; model: string; title?: string | null }) {
  db.insert(conversations)
    .values({ id: input.id, model: input.model, title: input.title ?? null })
    .onConflictDoNothing()
    .run();
  return getConversation(db, input.id)!;
}

export function renameConversation(db: AppDb, id: string, title: string): boolean {
  const r = db
    .update(conversations)
    .set({ title, updatedAt: new Date() })
    .where(eq(conversations.id, id))
    .run();
  return r.changes > 0;
}

/** Set an auto-generated title only if the user hasn't named the conversation yet. */
export function setTitleIfEmpty(db: AppDb, id: string, title: string): boolean {
  const r = db
    .update(conversations)
    .set({ title })
    .where(and(eq(conversations.id, id), sql`${conversations.title} IS NULL`))
    .run();
  return r.changes > 0;
}

export function deleteConversation(db: AppDb, id: string): boolean {
  return db.delete(conversations).where(eq(conversations.id, id)).run().changes > 0;
}

export function loadMessages(db: AppDb, conversationId: string): UIMessage[] {
  return db
    .select()
    .from(messages)
    .where(eq(messages.conversationId, conversationId))
    .orderBy(messages.seq)
    .all()
    .map(
      (m) =>
        ({
          id: m.id,
          role: m.role,
          parts: m.parts,
          ...(m.metadata ? { metadata: m.metadata } : {}),
        }) as UIMessage,
    );
}

export function messageText(message: UIMessage): string {
  return message.parts
    .map((p) => (p.type === "text" ? p.text : ""))
    .filter(Boolean)
    .join("\n")
    .trim();
}

/**
 * Persist the full message list for a conversation (upsert by id; messages that
 * no longer exist in the list are removed). Runs in one transaction.
 */
export function saveMessages(db: AppDb, conversationId: string, list: UIMessage[], model: string) {
  db.transaction((tx) => {
    const ids = list.map((m) => m.id);
    // Remove stale rows first so the (conversation_id, seq) unique index can't collide.
    const existing = tx
      .select({ id: messages.id })
      .from(messages)
      .where(eq(messages.conversationId, conversationId))
      .all()
      .map((r) => r.id);
    const stale = existing.filter((id) => !ids.includes(id));
    if (stale.length) tx.delete(messages).where(inArray(messages.id, stale)).run();
    // Shift seq out of the way, then write final positions.
    tx.update(messages)
      .set({ seq: sql`-1 - ${messages.seq}` })
      .where(eq(messages.conversationId, conversationId))
      .run();

    list.forEach((m, seq) => {
      const meta = (m.metadata ?? null) as { model?: string } | null;
      const row = {
        id: m.id,
        conversationId,
        seq,
        role: m.role,
        parts: m.parts,
        metadata: meta,
        text: messageText(m),
        model: m.role === "assistant" ? (meta?.model ?? model) : null,
      };
      tx.insert(messages)
        .values(row)
        .onConflictDoUpdate({
          target: messages.id,
          set: { seq: row.seq, parts: row.parts, metadata: row.metadata, text: row.text },
        })
        .run();
    });
    tx.update(conversations)
      .set({ updatedAt: new Date(), model })
      .where(eq(conversations.id, conversationId))
      .run();
  });
}

export interface SearchHit {
  conversationId: string;
  title: string | null;
  snippet: string;
  updatedAt: number;
}

/** Search conversation titles and message text. Snippets mark matches with «…». */
export function searchConversations(db: AppDb, query: string, limit = 20): SearchHit[] {
  const terms = query
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s]/gu, " ")
    .split(/\s+/)
    .filter(Boolean);
  if (!terms.length) return [];
  const fts = terms.map((t) => `"${t}"*`).join(" AND ");
  const like = `%${query.trim().replace(/[%_]/g, (c) => `\\${c}`)}%`;

  const rows = db.all<{
    conversation_id: string;
    title: string | null;
    snippet: string;
    updated_at: number;
    rank: number;
  }>(sql`
    SELECT conversation_id, title, snippet, updated_at, MIN(rank) AS rank FROM (
      SELECT c.id AS conversation_id, c.title, c.title AS snippet, c.updated_at, -1000.0 AS rank
        FROM conversations c WHERE c.title LIKE ${like} ESCAPE '\\'
      UNION ALL
      SELECT m.conversation_id, c.title,
             snippet(messages_fts, 0, '«', '»', '…', 12) AS snippet,
             c.updated_at, bm25(messages_fts) AS rank
        FROM messages_fts
        JOIN messages m ON m.rowid = messages_fts.rowid
        JOIN conversations c ON c.id = m.conversation_id
        WHERE messages_fts MATCH ${fts}
    )
    GROUP BY conversation_id
    ORDER BY rank, updated_at DESC
    LIMIT ${limit}
  `);
  return rows.map((r) => ({
    conversationId: r.conversation_id,
    title: r.title,
    snippet: r.snippet ?? "",
    updatedAt: r.updated_at,
  }));
}
