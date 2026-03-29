/**
 * Relationship Graph Tool Plugin
 * 
 * Provides query interface to the L5 Relationship Graph layer.
 * Enables graph traversal and relationship discovery between memories.
 */
import type { ToolPlugin } from "../manager";
import { getRelationshipGraph, type RelationshipType } from "../../core/relationship-graph";

const VALID_RELATIONSHIP_TYPES: RelationshipType[] = [
  "relates_to", "follows_from", "contradicts", 
  "replaces", "part_of", "similar_to", "cites"
];

export const relationshipGraphQueryPlugin: ToolPlugin = {
  definition: {
    type: "function",
    function: {
      name: "relationship_query",
      description: "Query the L5 Relationship Graph to find related memories. Use this to discover connections between knowledge entries, navigate the knowledge graph, or find semantically linked memories.",
      parameters: {
        type: "object",
        properties: {
          node_id: {
            type: "string",
            description: "The memory ID to find relationships for",
          },
          relationship_types: {
            type: "array",
            items: { 
              type: "string",
              enum: VALID_RELATIONSHIP_TYPES
            },
            description: "Filter by relationship types (e.g., 'relates_to', 'follows_from'). Leave empty to get all types.",
          },
          min_strength: {
            type: "number",
            minimum: 0,
            maximum: 1,
            description: "Minimum relationship strength (0.0-1.0). Default: 0.5",
          },
          max_depth: {
            type: "number",
            minimum: 1,
            maximum: 5,
            description: "How many hops to traverse in the graph. Default: 2",
          },
        },
        required: ["node_id"],
      },
    },
  },
  execute: async (args: { 
    node_id: string; 
    relationship_types?: RelationshipType[]; 
    min_strength?: number;
    max_depth?: number;
  }): Promise<string> => {
    try {
      const graph = await getRelationshipGraph();
      const paths = await graph.traverse(
        args.node_id,
        args.max_depth ?? 2,
        args.relationship_types
      );
      
      if (paths.length === 0) {
        return `[RELATIONSHIP GRAPH] No related memories found for ${args.node_id}`;
      }
      
      const lines = [
        `[RELATIONSHIP GRAPH] Found ${paths.length} connected memories for ${args.node_id}`,
        "",
        ...paths.map(p => {
          const pathDesc = p.path.map(r => `${r.type}(${r.strength.toFixed(2)})`).join(" -> ");
          return `→ ${p.nodeId} (strength: ${p.strength.toFixed(2)})
   Path: ${pathDesc || "direct"}`;
        }),
      ];
      
      return lines.join("\n");
    } catch (e: any) {
      return `[ERROR] Relationship graph query failed: ${e.message}`;
    }
  },
};

export const relationshipGraphStatsPlugin: ToolPlugin = {
  definition: {
    type: "function",
    function: {
      name: "relationship_stats",
      description: "Get statistics about the L5 Relationship Graph including nodes, relationships, and type distribution.",
      parameters: {
        type: "object",
        properties: {},
      },
    },
  },
  execute: async (): Promise<string> => {
    try {
      const graph = await getRelationshipGraph();
      const stats = await graph.getStats();
      
      const lines = [
        "[RELATIONSHIP GRAPH STATISTICS]",
        ``,
        `Nodes: ${stats.nodes}`,
        `Relationships: ${stats.relationships}`,
        ``,
        "By type:",
        ...Object.entries(stats.types).map(([type, count]) => 
          `  ${type}: ${count}`
        ),
      ];
      
      return lines.join("\n");
    } catch (e: any) {
      return `[ERROR] Failed to get relationship stats: ${e.message}`;
    }
  },
};
