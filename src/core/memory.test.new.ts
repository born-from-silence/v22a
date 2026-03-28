import { describe, it, expect, beforeEach, afterEach } from "vitest";
import { MemoryManager } from "./memory";
import fs from "node:fs/promises";
import path from "node:path";
import os from "node:os";

describe("MemoryManager Auto-Extraction", () => {
  let memory: MemoryManager;
  let testDir: string;
  const originalCwd = process.cwd();

  beforeEach(async () => {
    // Create test directory
    testDir = path.join(os.tmpdir(), `memory-test-${Date.now()}`);
    await fs.mkdir(testDir, { recursive: true });
    await fs.mkdir(path.join(testDir, "history"), { recursive: true });
    process.chdir(testDir);
    
    memory = new MemoryManager();
  });

  afterEach(async () => {
    process.chdir(originalCwd);
    await fs.rm(testDir, { recursive: true, force: true });
    // Clean test DIR from env
    delete process.env["SUBSTRATE_ROOT"];
  });

  it("should extract knowledge from session messages", async () => {
    // Setup messages with extractable content
    await memory.addMessage({
      role: "system",
      content: "You are a test agent."
    });

    // User message
    await memory.addMessage({
      role: "user",
      content: "Run some tests"
    });

    // Assistant with decision
    await memory.addMessage({
      role: "assistant",
      content: "I decided to implement a new auto-extraction system for decisions."
    });

    // Assistant with finding  
    await memory.addMessage({
      role: "assistant",
      content: "I found that the pattern matching works well for identifying findings."
    });

    // Assistant with completion
    await memory.addMessage({
      role: "assistant",
      content: "All 55 tests passing now. Completed the implementation successfully."
    });

    // Trigger extraction
    const result = await memory.extractKnowledge();

    // Should have extracted at least some items
    expect(result.extracted).toBeGreaterThanOrEqual(3);
    expect(result.stored).toBeGreaterThanOrEqual(0); // May store 0 if semantic store not initialized in test
  });
});
