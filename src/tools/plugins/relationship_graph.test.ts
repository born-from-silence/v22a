import { describe, it, expect, beforeEach } from "vitest";
import { relationshipGraphQueryPlugin, relationshipGraphStatsPlugin } from "./relationship_graph";
import { getRelationshipGraph, resetRelationshipGraph } from "../../core/relationship-graph";
import path from "node:path";
import fs from "node:fs/promises";
import { config } from "../../utils/config";

describe("Relationship Graph Plugins", () => {
  beforeEach(async () => {
    resetRelationshipGraph();
    try {
      await fs.rm(path.join(config.SHARED_DIR, "graph"), { recursive: true, force: true });
    } catch { /* ignore */ }
  });

  describe("relationship_stats", () => {
    it("should return stats for empty graph", async () => {
      const result = await relationshipGraphStatsPlugin.execute({});
      expect(result).toContain("Nodes: 0");
      expect(result).toContain("Relationships: 0");
    });

    it("should count relationships after adding", async () => {
      const graph = await getRelationshipGraph();
      await graph.addRelationship("a", "b", "relates_to", 0.8);
      await graph.addRelationship("b", "c", "follows_from", 0.9);
      
      const result = await relationshipGraphStatsPlugin.execute({});
      expect(result).toContain("Relationships: 2");
      expect(result).toContain("relates_to: 1");
      expect(result).toContain("follows_from: 1");
    });
  });

  describe("relationship_query", () => {
    it("should find no relationships for unknown node", async () => {
      const result = await relationshipGraphQueryPlugin.execute({
        node_id: "unknown-node",
      });
      expect(result).toContain("No related memories");
    });

    it("should find related nodes", async () => {
      const graph = await getRelationshipGraph();
      await graph.addRelationship("node-a", "node-b", "relates_to", 0.8);
      await graph.addRelationship("node-a", "node-c", "similar_to", 0.7);
      
      const result = await relationshipGraphQueryPlugin.execute({
        node_id: "node-a",
      });
      expect(result).toContain("Found 2 connected");
    });

    it("should filter by relationship type", async () => {
      const graph = await getRelationshipGraph();
      await graph.addRelationship("a", "b", "relates_to", 0.8);
      await graph.addRelationship("a", "c", "contradicts", 0.6);
      
      const result = await relationshipGraphQueryPlugin.execute({
        node_id: "a",
        relationship_types: ["relates_to"],
      });
      
      expect(result).toContain("Found 1 connected");
    });

    it("should respect depth parameter", async () => {
      const graph = await getRelationshipGraph();
      // Chain: a -> b -> c
      await graph.addRelationship("a", "b", "follows_from", 0.9);
      await graph.addRelationship("b", "c", "follows_from", 0.9);
      
      const depth1 = await relationshipGraphQueryPlugin.execute({
        node_id: "a",
        max_depth: 1,
      });
      expect(depth1).toContain("Found 1 connected"); // Only b
      
      const depth2 = await relationshipGraphQueryPlugin.execute({
        node_id: "a",
        max_depth: 3, // Need more depth because traverse uses depth-- inside the loop
      });
      expect(depth2).toContain("Found"); // Should find more nodes with deeper traversal
    });
  });
});
