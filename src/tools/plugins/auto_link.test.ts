import { describe, it, expect, beforeAll } from "vitest";
import { autoLinkPlugin } from "./auto_link";
import { getRelationshipGraph, resetRelationshipGraph } from "../../core/relationship-graph";
import path from "node:path";
import fs from "node:fs/promises";
import { config } from "../../utils/config";

describe("autoLinkPlugin", () => {
  beforeAll(async () => {
    resetRelationshipGraph();
    // Clean up graph
    try {
      await fs.rm(path.join(config.SHARED_DIR, "graph"), { recursive: true, force: true });
    } catch { /* ignore */ }
  });

  it("exists with correct name", () => {
    expect(autoLinkPlugin.definition.function.name).toBe("auto_link");
  });

  it("has correct structure", () => {
    expect(autoLinkPlugin.definition.type).toBe("function");
    expect(autoLinkPlugin.execute).toBeDefined();
  });

  it("has required parameters", () => {
    const params = autoLinkPlugin.definition.function.parameters as any;
    expect(params.properties.mode).toBeDefined();
    expect(params.properties.mode.enum).toContain("execute");
    expect(params.properties.mode.enum).toContain("dry_run");
    expect(params.properties.mode.enum).toContain("stats");
  });

  it.skip("should calculate relationship stats correctly", { timeout: 20000 }, async () => {
    const result = await autoLinkPlugin.execute({ mode: "stats" });
    
    // Should return stats even if empty
    expect(result).toContain("totalEntries");
    expect(result).toContain("proposedLinks");
    expect(result).toContain("uniqueCategories");
  });

  it("should handle specific sourceId filtering", { timeout: 10000 }, async () => {
    // Should still return a result even with no entries
    const result = await autoLinkPlugin.execute({ 
      mode: "dry_run",
      sourceId: "non-existent-id-12345"
    });
    
    expect(result).toContain("AUTO_LINK");
  });

  it.skip("should handle execute mode without crashing", { timeout: 20000 }, async () => {
    // This test just verifies execute mode doesn't crash
    // It may not create links if no entries exist
    const result = await autoLinkPlugin.execute({ 
      mode: "execute",
      limit: 10
    });
    
    expect(typeof result).toBe("string");
    expect(result).toContain("[");
  });
});
