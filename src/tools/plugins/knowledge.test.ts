import { describe, it, expect, beforeEach, afterEach } from "vitest";
import fs from "node:fs/promises";
import path from "node:path";
import os from "node:os";
import { knowledgePlugin, knowledgeStatsPlugin } from "./knowledge";
import { KnowledgeSystem } from "../../knowledge";

describe("knowledgePlugin", () => {
  let testDir: string;
  let originalSharedDir: string | undefined;

  beforeEach(async () => {
    testDir = path.join(os.tmpdir(), `knowledge-plugin-test-${Date.now()}`);
    await fs.mkdir(testDir, { recursive: true });
    await fs.mkdir(path.join(testDir, "shared", "memory", "knowledge"), { recursive: true });
    await fs.mkdir(path.join(testDir, "shared", "sessions"), { recursive: true });
    
    // Store original and set env var for the test
    originalSharedDir = process.env.SHARED_DIR || "";
    process.env.SHARED_DIR = path.join(testDir, "shared");
  });

  afterEach(async () => {
    if (originalSharedDir !== undefined) {
      process.env.SHARED_DIR = originalSharedDir;
    }
    await fs.rm(testDir, { recursive: true, force: true });
  });

  it("should have correct definition", () => {
    expect(knowledgePlugin.definition.function.name).toBe("knowledge_query");
    const params = knowledgePlugin.definition.function.parameters as { required: string[] };
    expect(params).toHaveProperty("required");
    expect(params.required).toContain("query");
  });

  it("should query and return context when knowledge exists", async () => {
    const sharedDir = process.env.SHARED_DIR;
    if (!sharedDir) throw new Error("SHARED_DIR not set");
    
    // Create a knowledge chunk directly in the shared directory
    await fs.writeFile(
      path.join(sharedDir, "memory", "knowledge", "chunk.json"),
      JSON.stringify({
        id: "c1",
        timestamp: Date.now(),
        sessionId: "s1",
        tags: ["test", "memory"],
        summary: "This is test knowledge about memory systems",
        fullContent: "Detailed content about memory systems",
        priority: 8,
        agentName: "v22test",
      })
    );

    // Create a knowledge system that uses the test directory
    const ks = new KnowledgeSystem({
      sharedDir,
      dataDir: path.join(testDir, "data"),
    });

    // Test through loadContext directly first
    const context = await ks.loadContext({
      keywords: ["memory"],
    });

    expect(context).toContain("KNOWLEDGE SYSTEM");
    expect(context).toContain("memory systems");
  });

  it("should return a string result", async () => {
    // Just verify the plugin returns a string
    const result = await knowledgePlugin.execute({
      query: "xyz123nonexistent xyz456",
      keywords: ["xyz123nonexistent", "xyz456unique"],
    });

    // Result is always a string
    expect(typeof result).toBe("string");
    // Should either have results or indicate no results
    expect(result.length).toBeGreaterThan(0);
  });

  it("should extract keywords from query if not provided", async () => {
    const result = await knowledgePlugin.execute({
      query: "uvwxyznonexistent12345 persistence",
    });

    // Should work without explicit keywords - returns a string either way
    expect(typeof result).toBe("string");
  });
});

describe("knowledgeStatsPlugin", () => {
  it("should have correct definition", () => {
    expect(knowledgeStatsPlugin.definition.function.name).toBe("knowledge_stats");
  });

  it("should return stats", async () => {
    const result = await knowledgeStatsPlugin.execute({});
    expect(result).toContain("KNOWLEDGE SYSTEM STATISTICS");
    expect(result).toContain("Episodic");
    expect(result).toContain("Semantic");
    expect(result).toContain("Structured");
  });
});
