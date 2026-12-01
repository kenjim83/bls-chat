import type { UIMessage } from "ai";
import { beforeEach, describe, expect, it } from "vitest";
import { openAppDb } from "@/server/db/app/open";
import {
  type AppDb,
  createConversation,
  deleteConversation,
  getConversation,
  listConversations,
  loadMessages,
  renameConversation,
  saveMessages,
  searchConversations,
  setTitleIfEmpty,
} from "@/server/db/app/repo";

const msg = (id: string, role: "user" | "assistant", text: string): UIMessage => ({
  id,
  role,
  parts: [{ type: "text", text }],
});

let db: AppDb;
beforeEach(() => {
  db = openAppDb(":memory:").db;
});

describe("app repo", () => {
  it("creates, lists, renames and deletes conversations", () => {
    createConversation(db, { id: "c1", model: "m" });
    createConversation(db, { id: "c2", model: "m" });
    expect(listConversations(db)).toHaveLength(2);
    expect(renameConversation(db, "c1", "Jobs")).toBe(true);
    expect(getConversation(db, "c1")?.title).toBe("Jobs");
    expect(deleteConversation(db, "c1")).toBe(true);
    expect(listConversations(db).map((c) => c.id)).toEqual(["c2"]);
    expect(deleteConversation(db, "nope")).toBe(false);
  });

  it("auto title never overwrites a user title", () => {
    createConversation(db, { id: "c1", model: "m" });
    expect(setTitleIfEmpty(db, "c1", "Auto")).toBe(true);
    renameConversation(db, "c1", "Mine");
    expect(setTitleIfEmpty(db, "c1", "Auto 2")).toBe(false);
    expect(getConversation(db, "c1")?.title).toBe("Mine");
  });

  it("saves, reorders and reloads messages; cascades on delete", () => {
    createConversation(db, { id: "c1", model: "m" });
    saveMessages(db, "c1", [msg("u1", "user", "hi"), msg("a1", "assistant", "hello")], "m");
    saveMessages(
      db,
      "c1",
      [msg("u1", "user", "hi"), msg("a1", "assistant", "hello again"), msg("u2", "user", "more")],
      "m",
    );
    const loaded = loadMessages(db, "c1");
    expect(loaded.map((m) => m.id)).toEqual(["u1", "a1", "u2"]);
    expect(loaded[1].parts).toEqual([{ type: "text", text: "hello again" }]);
    // Regenerate-style rewrite: drop the last two.
    saveMessages(db, "c1", [msg("u1", "user", "hi")], "m");
    expect(loadMessages(db, "c1").map((m) => m.id)).toEqual(["u1"]);
    deleteConversation(db, "c1");
    expect(loadMessages(db, "c1")).toEqual([]);
  });

  it("searches message text and titles", () => {
    createConversation(db, { id: "c1", model: "m", title: "Pandemic unemployment" });
    createConversation(db, { id: "c2", model: "m" });
    saveMessages(db, "c2", [msg("u1", "user", "What was the participation rate for women?")], "m");
    expect(searchConversations(db, "particip").map((h) => h.conversationId)).toEqual(["c2"]);
    expect(searchConversations(db, "particip")[0].snippet).toContain("«participation»");
    expect(searchConversations(db, "pandemic").map((h) => h.conversationId)).toEqual(["c1"]);
    expect(searchConversations(db, '"; DROP TABLE x; --')).toEqual([]);
    deleteConversation(db, "c2");
    expect(searchConversations(db, "particip")).toEqual([]);
  });
});
