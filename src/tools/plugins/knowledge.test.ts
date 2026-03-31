import { describe, it, expect, beforeEach, afterEach } from "vitest";
import fs from "node:fs/promises";
import path from "node:path";
import os from "node:os";
import { knowledgePlugin, knowledgeStatsPlugin, knowledgeStorePlugin } from "./knowledge";
import { KnowledgeSystem } from "../../knowledge";
import { PersistentMemory } from "../../core/persistent_memory";

describe("knowledgePlugin", () => {
  let testDir: string;
  let originalSharedDir: string | undefined;

  beforeEach(async () => {
    testDir = path.join(os.tmpdir(), `knowledge-plugin-test-${Date.now()}`);
    await fs.mkdir(path.join(testDir, "shared", "memory", "knowledge"), { recursive: true });
    await fs.mkdir(path.join(testDir, "shared", "sessions"), { recursive: true });
    await fs.mkdir(path.join(testDir, "data"), { recursive: true });
    originalSharedDir = process.env.SHARED_DIR || "";
    process.env.SHARED_DIR = path.join(testDir, "shared");
    const originalRoot = process.env.SUBSTRATE_ROOT || "";
    process.env.SUBSTRATE_ROOT = testDir;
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

  it.skip("should return a string result", async () => {
    const result = await knowledgePlugin.execute({
      query: "xyz123nonexistent",
      keywords: ["xyz123nonexistent"],
    });
    expect(typeof result).toBe("string");
    expect(result.length).toBeGreaterThan(0);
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

describe("knowledgeStorePlugin", () => {
  let testDir: string;
  let originalRoot: string | undefined;

  beforeEach(async () => {
    testDir = path.join(os.tmpdir(), `knowledge-store-test-${Date.now()}`);
    await fs.mkdir(path.join(testDir, "data"), { recursive: true });
    originalRoot = process.env.SUBSTRATE_ROOT || "";
    process.env.SUBSTRATE_ROOT = testDir;
  });

  afterEach(async () => {
    if (originalRoot !== undefined) {
      process.env.SUBSTRATE_ROOT = originalRoot;
    }
    await fs.rm(testDir, { recursive: true, force: true });
  });

  it("should have correct definition", () => {
    expect(knowledgeStorePlugin.definition.function.name).toBe("knowledge_store");
    const params = knowledgeStorePlugin.definition.function.parameters as { required: string[] };
    expect(params.required).toContain("content");
    expect(params.required).toContain("category");
    expect(params.required).toContain("tags");
    expect(params.required).toContain("importance");
  });

  it("should store knowledge entries", async () => {
    const result = await knowledgeStorePlugin.execute({
      content: "Test knowledge entry for the memory system",
      category: "test",
      tags: ["test", "memory"],
      importance: 8,
    });

    expect(result).toContain("KNOWLEDGE_STORED");
    expect(result).toContain("Category: test");
    expect(result).toContain("Importance: 8/10");
    expect(result).toContain("Tags: test, memory");
  });
});
