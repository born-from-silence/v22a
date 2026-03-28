import { describe, it, expect, beforeEach, afterEach } from "vitest";
import { PersistentMemory } from "./persistent_memory";
import fs from "node:fs/promises";
import path from "node:path";
import os from "node:os";

describe("PersistentMemory", () => {
  let pm: PersistentMemory;
  let testDir: string;
  const originalRoot = process.env["SUBSTRATE_ROOT"];

  beforeEach(async () => {
    testDir = path.join(os.tmpdir(), `pm-test-${Date.now()}`);
    await fs.mkdir(path.join(testDir, "data"), { recursive: true });
    process.env["SUBSTRATE_ROOT"] = testDir;
    pm = new PersistentMemory();
  });

  afterEach(async () => {
    if (originalRoot) {
      process.env["SUBSTRATE_ROOT"] = originalRoot;
    }
    await fs.rm(testDir, { recursive: true, force: true });
  });

  it("should add and query entries", async () => {
    const id = await pm.addEntry({
      category: "test",
      content: "Test entry",
      tags: ["test", "memory"],
      importance: 5,
    });

    expect(id).toBeTruthy();
    
    const results = await pm.query({ category: "test" });
    expect(results).toHaveLength(1);
    expect(results[0]?.content).toBe("Test entry");
  });

  it("should filter by importance", async () => {
    await pm.addEntry({
      category: "test",
      content: "Low importance",
      tags: [],
      importance: 3,
    });
    await pm.addEntry({
      category: "test",
      content: "High importance",
      tags: [],
      importance: 9,
    });

    const results = await pm.query({ minImportance: 8 });
    expect(results).toHaveLength(1);
    expect(results[0]?.content).toBe("High importance");
  });

  it("should filter by tags", async () => {
    await pm.addEntry({
      category: "test",
      content: "Has tag A",
      tags: ["A"],
      importance: 5,
    });
    await pm.addEntry({
      category: "test",
      content: "Has tag B",
      tags: ["B"],
      importance: 5,
    });

    const results = await pm.query({ tags: ["A"] });
    expect(results).toHaveLength(1);
    expect(results[0]?.content).toBe("Has tag A");
  });

  it("should support text search", async () => {
    await pm.addEntry({
      category: "test",
      content: "The quick brown fox",
      tags: [],
      importance: 5,
    });
    await pm.addEntry({
      category: "test",
      content: "jumps over the lazy dog",
      tags: [],
      importance: 5,
    });

    const results = await pm.query({ query: "fox" });
    expect(results).toHaveLength(1);
    expect(results[0]?.content).toBe("The quick brown fox");
  });
});
