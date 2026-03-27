import { describe, test, expect } from "vitest";
import { SemanticMemoryStore, type KnowledgeQuery } from "./semantic-memory";
import fs from "node:fs/promises";
import path from "node:path";
import os from "node:os";

// Generate unique tmp dir per test instance
const getStore = async () => {
  const dir = path.join(os.tmpdir(), `semantic-test-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`);
  const store = new SemanticMemoryStore("knowledge");
  // Mock the baseDir to use our temp directory
  (store as any).baseDir = path.join(dir, "memory");
  (store as any).knowledgeDir = path.join((store as any).baseDir, "knowledge");
  (store as any).indexFile = path.join((store as any).baseDir, "knowledge-index.json");
  await store.initialize();
  return store;
};

describe("SemanticMemoryStore", () => {
  test("should store and retrieve chunks", async () => {
    const store = await getStore();
    const id = await store.storeChunk({
      sessionId: "test-session",
      tags: ["test", "memory"],
      summary: "Testing the semantic memory store",
      agentName: "test-agent",
      priority: 5,
    });

    expect(id).toContain("chunk-");

    const results = await store.query({ keywords: ["semantic", "memory"] });
    expect(results.length).toBe(1);
    expect(results[0]!.summary).toBe("Testing the semantic memory store");
  });

  test("should filter by minimum priority", async () => {
    const store = await getStore();
    await store.storeChunk({
      sessionId: "s1",
      tags: [],
      summary: "Low priority knowledge",
      agentName: "test",
      priority: 1,
    });

    await store.storeChunk({
      sessionId: "s2",
      tags: [],
      summary: "High priority knowledge",
      agentName: "test",
      priority: 8,
    });

    const high = await store.query({ keywords: ["priority"], minPriority: 5 });
    expect(high.length).toBe(1);
    expect(high[0]!.priority).toBe(8);
  });

  test("should get session knowledge", async () => {
    const store = await getStore();
    const sessionId = "my-session";
    
    await store.storeChunk({
      sessionId,
      tags: ["session"],
      summary: "Session chunk 1",
      agentName: "test",
      priority: 3,
    });

    await store.storeChunk({
      sessionId,
      tags: ["session"],
      summary: "Session chunk 2",
      agentName: "test",
      priority: 3,
    });

    const chunks = await store.getSessionKnowledge(sessionId);
    expect(chunks.length).toBe(2);
  });

  test("should summarize messages and store", async () => {
    const store = await getStore();
    const messages = [
      { role: "user" as const, content: "How can I persist knowledge across sessions?" },
      { role: "assistant" as const, content: "You should use the SemanticMemoryStore class." },
      { role: "tool" as const, content: "Created file semantic-memory.ts", tool_call_id: "1" },
    ];

    const id = await store.summarizeAndStore(messages, "test-session", "v22a");
    expect(id).toBeTruthy();

    const results = await store.query({ keywords: ["semantic", "persist"] });
    expect(results.length).toBeGreaterThan(0);
  });

  test("should generate cold start context", async () => {
    const store = await getStore();
    await store.storeChunk({
      sessionId: "old-session",
      tags: ["important", "config"],
      summary: "Important config: MAX_TOKENS=100000",
      fullContent: "We decided the max token limit should be 100000",
      agentName: "v22a",
      priority: 9,
    });

    const context = await store.getColdStartContext(["token", "limit", "config"]);
    expect(context).toContain("[SEMANTIC MEMORY]");
    expect(context).toContain("MAX_TOKENS=100000");
  });

  test("should handle empty results gracefully", async () => {
    const store = await getStore();
    const context = await store.getColdStartContext(["nonexistent-topic"]);
    expect(context).toContain("No relevant prior knowledge");
  });
});
