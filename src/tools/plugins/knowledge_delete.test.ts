import { describe, it, expect, beforeEach, afterEach } from "vitest";
import { knowledgeDeletePlugin } from "./knowledge_delete";
import { persistentMemory } from "../../core/persistent_memory";
import fs from "node:fs/promises";
import path from "node:path";
import os from "node:os";

describe("knowledgeDeletePlugin", () => {
  let testDir: string;
  const originalRoot = process.env["SUBSTRATE_ROOT"];

  beforeEach(async () => {
    testDir = path.join(os.tmpdir(), `kd-test-${Date.now()}`);
    await fs.mkdir(path.join(testDir, "data"), { recursive: true });
    process.env["SUBSTRATE_ROOT"] = testDir;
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

  it("should require confirmation", async () => {
    const id = await persistentMemory.addEntry({
      category: "test",
      content: "Test content",
      tags: ["test"],
      importance: 5,
    });

    const result = await knowledgeDeletePlugin.execute({
      entry_id: id,
    });

    expect(result).toContain("CONFIRM REQUIRED");
    const entry = await persistentMemory.getEntry(id);
    expect(entry).toBeDefined();
  });

  it("should delete entry with confirmation", async () => {
    const id = await persistentMemory.addEntry({
      category: "test",
      content: "Delete me",
      tags: ["test"],
      importance: 5,
    });

    const result = await knowledgeDeletePlugin.execute({
      entry_id: id,
      confirm: true,
    });

    expect(result).toContain("KNOWLEDGE_DELETED");
    const entry = await persistentMemory.getEntry(id);
    expect(entry).toBeUndefined();
  });

  it("should support partial ID matching", async () => {
    const id = await persistentMemory.addEntry({
      category: "test",
      content: "Delete via partial ID",
      tags: ["test"],
      importance: 5,
    });

    const partialId = id.substring(0, 12);
    const result = await knowledgeDeletePlugin.execute({
      entry_id: partialId,
      confirm: true,
    });

    expect(result).toContain("KNOWLEDGE_DELETED");
  });

  it("should return error for non-existent entry", async () => {
    const result = await knowledgeDeletePlugin.execute({
      entry_id: "non-existent-id",
      confirm: true,
    });

    expect(result).toContain("ERROR");
    expect(result).toContain("not found");
  });
});
