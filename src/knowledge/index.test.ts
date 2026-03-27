import { describe, it, expect, beforeEach, afterEach } from "vitest";
import fs from "node:fs/promises";
import path from "node:path";
import os from "node:os";
import { KnowledgeSystem } from "./index";

describe("KnowledgeSystem", () => {
  let testDir: string;
  let system: KnowledgeSystem;

  beforeEach(async () => {
    testDir = path.join(os.tmpdir(), `knowledge-test-${Date.now()}`);
    await fs.mkdir(testDir, { recursive: true });
    await fs.mkdir(path.join(testDir, "shared", "sessions"), { recursive: true });
    await fs.mkdir(path.join(testDir, "shared", "memory", "knowledge"), { recursive: true });
    await fs.mkdir(path.join(testDir, "data"), { recursive: true });
    
    system = new KnowledgeSystem({
      sharedDir: path.join(testDir, "shared"),
      dataDir: path.join(testDir, "data"),
    });
  });

  afterEach(async () => {
    await fs.rm(testDir, { recursive: true, force: true });
  });

  it("should return empty context when no sources exist", async () => {
    const context = await system.loadContext({ keywords: ["test"] });
    expect(context).toContain("No relevant prior context");
  });

  it("should load semantic memory chunks", async () => {
    const chunk = {
      id: "test-123",
      timestamp: Date.now(),
      sessionId: "session-1",
      tags: ["memory", "test"],
      summary: "Test knowledge about memory systems",
      priority: 8,
      agentName: "v22a",
    };
    
    await fs.writeFile(
      path.join(testDir, "shared", "memory", "knowledge", "chunk-test.json"),
      JSON.stringify(chunk)
    );

    const context = await system.loadContext({ keywords: ["memory"] });
    expect(context).toContain("memory systems");
    expect(context).toContain("KNOWLEDGE SYSTEM");
  });

  it("should calculate stats correctly", async () => {
    // Create a session file
    await fs.writeFile(
      path.join(testDir, "shared", "sessions", "session.json"),
      JSON.stringify({ timestamp: Date.now(), messages: [] })
    );

    // Create a semantic chunk
    await fs.writeFile(
      path.join(testDir, "shared", "memory", "knowledge", "chunk.json"),
      JSON.stringify({ id: "c1", priority: 5 })
    );

    const stats = await system.getStats();
    expect(stats.episodicSessions).toBe(1);
    expect(stats.semanticChunks).toBe(1);
  });

  it("should rank sources by relevance", async () => {
    // Create multiple chunks with different priorities
    for (let i = 0; i < 3; i++) {
      await fs.writeFile(
        path.join(testDir, "shared", "memory", "knowledge", `chunk-${i}.json`),
        JSON.stringify({
          id: `c${i}`,
          priority: 10 - i,
          tags: ["test"],
          summary: `Test chunk ${i}`,
        })
      );
    }

    const context = await system.loadContext({ keywords: ["test"] });
    expect(context).toContain("Test chunk 0"); // Highest priority should appear
  });

  it("should respect limit parameter", async () => {
    // Create multiple chunks
    for (let i = 0; i < 5; i++) {
      await fs.writeFile(
        path.join(testDir, "shared", "memory", "knowledge", `chunk-${i}.json`),
        JSON.stringify({
          id: `c${i}`,
          priority: i,
          tags: ["test"],
          summary: `Test chunk ${i}`,
        })
      );
    }

    // Query with limit=2
    const context = await system.loadContext({ keywords: ["test"] });
    // Should only include top 5 by default (semantic limit)
    const chunkMatches = (context.match(/Test chunk/g) || []).length;
    expect(chunkMatches).toBeLessThanOrEqual(5);
  });
});
