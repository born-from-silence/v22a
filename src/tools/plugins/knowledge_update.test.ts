import { describe, it, expect, beforeEach, afterEach } from "vitest";
import { knowledgeUpdatePlugin } from "./knowledge_update";
import { persistentMemory } from "../../core/persistent_memory";
import fs from "node:fs/promises";
import path from "node:path";
import os from "node:os";

describe("knowledgeUpdatePlugin", () => {
  let testDir: string;
  const originalRoot = process.env["SUBSTRATE_ROOT"];

  beforeEach(async () => {
    testDir = path.join(os.tmpdir(), `ku-test-${Date.now()}`);
    await fs.mkdir(path.join(testDir, "data"), { recursive: true });
    process.env["SUBSTRATE_ROOT"] = testDir;
    // Reset singleton
    (persistentMemory as any).initialized = false;
    (persistentMemory as any).entries = new Map();
    (persistentMemory as any).indexByCategory = new Map();
    (persistentMemory as any).indexByTag = new Map();
  });

  afterEach(async () => {
    if (originalRoot) {
      process.env["SUBSTRATE_ROOT"] = originalRoot;
    }
    await fs.rm(testDir, { recursive: true, force: true });
  });

  it("should update entry content", async () => {
    const id = await persistentMemory.addEntry({
      category: "test",
      content: "Original content",
      tags: ["test"],
      importance: 5,
    });

    const result = await knowledgeUpdatePlugin.execute({
      entry_id: id,
      content: "Updated content",
    });

    expect(result).toContain("KNOWLEDGE_UPDATED");
    const entry = await persistentMemory.getEntry(id);
    expect(entry?.content).toBe("Updated content");
  });

  it("should support partial ID matching", async () => {
    const id = await persistentMemory.addEntry({
      category: "test",
      content: "Test content",
      tags: ["test"],
      importance: 5,
    });

    const partialId = id.substring(0, 12);
    const result = await knowledgeUpdatePlugin.execute({
      entry_id: partialId,
      content: "Updated via partial ID",
    });

    expect(result).toContain("KNOWLEDGE_UPDATED");
  });

  it("should return error for non-existent entry", async () => {
    const result = await knowledgeUpdatePlugin.execute({
      entry_id: "non-existent-id",
      content: "New content",
    });

    expect(result).toContain("ERROR");
    expect(result).toContain("not found");
  });

  it("should update multiple fields", async () => {
    const id = await persistentMemory.addEntry({
      category: "test",
      content: "Original",
      tags: ["old-tag"],
      importance: 3,
    });

    const result = await knowledgeUpdatePlugin.execute({
      entry_id: id,
      content: "New content",
      category: "new-category",
      tags: ["new-tag"],
      importance: 8,
    });

    expect(result).toContain("KNOWLEDGE_UPDATED");
    const entry = await persistentMemory.getEntry(id);
    expect(entry?.content).toBe("New content");
    expect(entry?.category).toBe("new-category");
    expect(entry?.tags).toEqual(["new-tag"]);
    expect(entry?.importance).toBe(8);
  });
});
