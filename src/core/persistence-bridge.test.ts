import { describe, it, expect, beforeEach, afterEach } from "vitest";
import { PersistenceBridge } from "./persistence-bridge";
import type { Message } from "./memory";
import fs from "node:fs/promises";
import path from "node:path";
import os from "node:os";

describe("PersistenceBridge", () => {
  let bridge: PersistenceBridge;
  let testDir: string;
  const originalEnv = process.env.SUBSTRATE_ROOT;

  beforeEach(async () => {
    testDir = path.join(os.tmpdir(), `persistence-test-${Date.now()}`);
    await fs.mkdir(testDir, { recursive: true });
    process.env.SUBSTRATE_ROOT = testDir;
    
    // Need to reset module to pick up new config
    // For now, test without config dependency
    bridge = new PersistenceBridge();
  });

  afterEach(async () => {
    await fs.rm(testDir, { recursive: true, force: true });
    process.env.SUBSTRATE_ROOT = originalEnv;
  });

  it("should create singleton", () => {
    expect(bridge).toBeDefined();
    expect(bridge.getCurrentSessionId()).toContain("v22");
  });
});
