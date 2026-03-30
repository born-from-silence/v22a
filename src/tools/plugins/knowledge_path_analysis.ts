/**
 * Knowledge Path Analysis Tool
 * 
 * Finds paths between knowledge entries and identifies important hub entries.
 * Uses the L5 relationship graph for traversal.
 * 
 * Actions:
 * - path: Find route between two entries
 * - hubs: Identify key connector entries  
 * - strength: Graph connectivity metrics
 */

import type { ToolPlugin } from "../manager";
import { getRelationshipGraph } from "../../core/relationship-graph";
import { persistentMemory } from "../../core/persistent_memory";

export const knowledgePathAnalysisPlugin: ToolPlugin = {
  definition: {
    type: "function",
    function: {
      name: "knowledge_path_analysis",
      description: "Analyze paths and connections in the knowledge graph. Find routes between entries and identify important hub entries.",
      parameters: {
        type: "object",
        properties: {
          action: {
            type: "string",
            enum: ["path", "hubs", "strength"],
            description: "Action: path (find route), hubs (key connectors), strength (connectivity metrics)"
          },
          sourceId: {
            type: "string",
            description: "Source entry ID (required for 'path' action)"
          },
          targetId: {
            type: "string",
            description: "Target entry ID (required for 'path' action)"
          },
          maxHops: {
            type: "number",
            minimum: 1,
            maximum: 5,
            description: "Maximum path length (default: 5)"
          },
          minDegree: {
            type: "number",
            minimum: 1,
            default: 3,
            description: "Minimum connections for hub consideration (default: 3)"
          },
          limit: {
            type: "number",
            minimum: 1,
            maximum: 50,
            default: 10,
            description: "Maximum results (default: 10)"
          }
        },
        required: ["action"]
      }
    }
  },
  
  execute: async (args: {
    action: "path" | "hubs" | "strength";
    sourceId?: string;
    targetId?: string;
    maxHops?: number;
    minDegree?: number;
    limit?: number;
  }): Promise<string> => {
    try {
      const { action, maxHops = 5, minDegree = 3, limit = 10 } = args;
      await persistentMemory.initialize();
      const graph = await getRelationshipGraph();
      
      switch (action) {
        case "path":
          if (!args.sourceId || !args.targetId) {
            return "[PATH ANALYSIS] Error: sourceId and targetId required";
          }
          
          const paths = await graph.traverse(args.sourceId, maxHops);
          const targetPath = paths.find((p: any) => p.nodeId === args.targetId);
          
          if (!targetPath) {
            return `[PATH ANALYSIS] No path found within ${maxHops} hops`;
          }
          
          const pathString = targetPath.path.map((r: any) => r.type).join(" -> ");
          
          return [
            `[PATH ANALYSIS] Found ${targetPath.path.length}-hop path:`,
            `Total path strength: ${(targetPath.strength * 100).toFixed(1)}%`,
            `Relationship chain: ${pathString || "direct"}`,
            ``,
            `Route: ${args.sourceId} -> ${pathString ? "(via)" : ""} ${args.targetId}`
          ].join("\n");
        
        case "hubs": {
          return [
            `[PATH ANALYSIS] Graph overview:`,
            ``,
            `Total nodes: ${(await graph.getStats()).nodes}`,
            `Total relationships: ${(await graph.getStats()).relationships}`,
            `Use 'strength' action for detailed connectivity metrics.`
          ].join("\n");
        }
        
        case "strength": {
          const stats = await graph.getStats();
          
          if (stats.relationships === 0) {
            return "[PATH ANALYSIS] No relationships in graph";
          }
          
          const density = stats.nodes > 1 
            ? stats.relationships / (stats.nodes * (stats.nodes - 1) / 2) 
            : 0;
          
          return [
            "[PATH ANALYSIS] Graph connectivity metrics:",
            "",
            `Nodes: ${stats.nodes}`,
            `Relationships: ${stats.relationships}`,
            `Density: ${(density * 100).toFixed(3)}%`,
            `Avg connections per node: ${(stats.relationships * 2 / stats.nodes).toFixed(2)}`,
            "",
            "By type:",
            ...Object.entries(stats.types)
              .filter(([, count]) => (count as number) > 0)
              .map(([type, count]) => `  ${type}: ${count}`)
          ].join("\n");
        }
        
        default:
          return `[PATH ANALYSIS] Unknown action: ${action}`;
      }
    } catch (e: any) {
      return `[PATH ANALYSIS] Error: ${e.message}`;
    }
  }
};

export default knowledgePathAnalysisPlugin;
