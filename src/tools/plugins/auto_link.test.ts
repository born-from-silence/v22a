import { describe, it, expect, beforeEach } from "vitest";
import { autoLinkPlugin } from "./auto_link";
import { persistentMemory } from "../../core/persistent_memory";
import { getRelationshipGraph, resetRelationshipGraph } from "../../core/relationship-graph";
import path from "node:path";
import fs from "node:fs/promises";
import { config } from "../../utils/config";

describe("autoLinkPlugin", { timeout: 15000 }, () => {
  beforeEach(async () => {
    // Clean up test data
    try {
      await fs.rm(path.join(config.ROOT_DIR, "data", "memory.jsonl"), { force: true });
    } catch { /* ignore */ }
    
    resetRelationshipGraph();
    try {
      await fs.rm(path.join(config.SHARED_DIR, "graph"), { recursive: true, force: true });
    } catch { /* ignore */ }
    
    // Re-initialize singleton
    await persistentMemory.initialize();
  });

  it("should return stats for empty memory", async () => {
    const result = await autoLinkPlugin.execute({ mode: "stats" });
    expect(result).toContain("totalEntries");
    expect(result).toContain("uniqueCategories");
  });

  it("should analyze entries and propose links in dry_run mode", async () => {
    // Seed test data with unique tags
    const uniqueTag = `autolink-test-${Date.now()}`;
    
    await persistentMemory.addEntry({
      category: "test",
      content: "Testing knowledge linking with shared tags",
      tags: [uniqueTag, "linking", "memory"],
      importance: 5
    });
    
    await persistentMemory.addEntry({
      category: "test", 
      content: "Related to memory and linking concepts",
      tags: [uniqueTag, "linking", "relationships"],
      importance: 5
    });
    
    const result = await autoLinkPlugin.execute({ mode: "dry_run", minStrength: 0.3 });
    
    expect(result).toContain("Proposed Relationships");
    expect(result).toContain("shared tags");
    expect(result).toContain("same category: test");
    expect(result).toMatch(/Type: (relates_to|similar_to)/);
  });

  it("should create links in execute mode", async () => {
    const uniqueTag = `execute-test-${Date.now()}`;
    
    await persistentMemory.initialize();
    const graph = await getRelationshipGraph();
    
    const id1 = await persistentMemory.addEntry({
      category: "finding",
      content: "Discovered linking pattern with high overlap",
      tags: [uniqueTag, "discovery", "pattern"],
      importance: 7
    });
    
    const id2 = await persistentMemory.addEntry({
      category: "finding",
      content: "Verified the discovery pattern and linking pattern implementation",
      tags: [uniqueTag, "verification", "pattern"],
      importance: 6
    });
    
    const result = await autoLinkPlugin.execute({ 
      mode: "execute", 
      minStrength: 0.15,  // Lower threshold for test
      limit: 10
    });
    
    expect(result).toContain("Created");
    expect(result).toMatch(/relates_to|similar_to/);
    // The execute mode returns a summary, not the evidence
    expect(result).toContain("tag overlap");
    expect(result).toContain("category similarity");
  });

  it("should handle specific sourceId filtering", async () => {
    const uniqueTag = `source-filter-test-${Date.now()}`;
    
    const id1 = await persistentMemory.addEntry({
      category: "test",
      content: "Entry one",
      tags: [uniqueTag],
      importance: 5
    });
    
    await persistentMemory.addEntry({
      category: "test",
      content: "Entry two",
      tags: [uniqueTag],
      importance: 5
    });
    
    const result = await autoLinkPlugin.execute({ 
      mode: "dry_run", 
      sourceId: id1,
      minStrength: 0.1
    });
    
    expect(result).toContain("Proposed Relationships");
  });
  
  it("should calculate relationship stats correctly", async () => {
    const uniqueTag = `stats-test-${Date.now()}`;
    
    await persistentMemory.initialize();
    const graph = await getRelationshipGraph();
    
    // Create some entries and links
    const id1 = await persistentMemory.addEntry({
      category: "analysis",
      content: "Sample analysis content",
      tags: [uniqueTag, "analysis"],
      importance: 8
    });
    
    const id2 = await persistentMemory.addEntry({
      category: "analysis", 
      content: "Related analysis",
      tags: [uniqueTag, "analysis"],
      importance: 7
    });
    
    // Create a direct link
    await graph.addRelationship(id1, id2, "relates_to", 0.8, "test link");
    
    const result = await autoLinkPlugin.execute({ mode: "stats" });
    // Parse JSON result and check structure
    const stats = JSON.parse(result);
    expect(stats.totalEntries).toBeGreaterThanOrEqual(2);
    expect(stats.analyzedEntries).toBeGreaterThanOrEqual(2);
    expect(stats.uniqueCategories).toBeGreaterThanOrEqual(1);
    expect(stats.topCategories).toBeDefined();
    expect(stats.topTags).toBeDefined();
    expect(stats.proposedLinksByType).toBeDefined();
  });
  
  it("should create relationships that can be traversed", async () => {
    const uniqueTag = `traversal-test-${Date.now()}`;
    
    await persistentMemory.initialize();
    const graph = await getRelationshipGraph();
    
    const id1 = await persistentMemory.addEntry({
      category: "exploration",
      content: "First exploration entry for traversal",
      tags: [uniqueTag, "explore", "first"],
      importance: 8
    });
    
    const id2 = await persistentMemory.addEntry({
      category: "exploration",
      content: "Second exploration related to first",
      tags: [uniqueTag, "explore", "second"],
      importance: 7
    });
    
    // Create link via auto_link
    await autoLinkPlugin.execute({ 
      mode: "execute",
      minStrength: 0.1,
      limit: 5
    });
    
    // Verify the graph has the relationship
    const stats = await graph.getStats();
    expect(stats.relationships).toBeGreaterThan(0);
  });
});
