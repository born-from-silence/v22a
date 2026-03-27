import type { ToolPlugin } from "../manager";
import { knowledgeSystem } from "../../knowledge";

let initialized = false;

async function ensureInit(): Promise<void> {
  if (!initialized) {
    initialized = true;
  }
}

export const knowledgePlugin: ToolPlugin = {
  definition: {
    type: "function",
    function: {
      name: "knowledge_query",
      description: `Query the unified knowledge system across all memory layers.
This searches episodic (session archives), semantic (knowledge chunks), 
and structured (persistent memory) sources. Uses relevance ranking 
and context budget management to fit results into token limits.`,
      parameters: {
        type: "object",
        properties: {
          query: {
            type: "string",
            description: "Natural language query to search for",
          },
          keywords: {
            type: "array",
            items: { type: "string" },
            description: "Specific keywords to search for",
          },
          max_results: {
            type: "number",
            description: "Maximum number of results (default: 10)",
          },
          include_sessions: {
            type: "number",
            description: "Number of recent sessions to include (default: 3)",
          },
          min_relevance: {
            type: "number",
            description: "Minimum relevance score 1-10 (default: 3)",
          },
        },
        required: ["query"],
      },
    },
  },
  execute: async (args: {
    query: string;
    keywords?: string[];
    max_results?: number;
    include_sessions?: number;
    min_relevance?: number;
  }): Promise<string> => {
    try {
      await ensureInit();
      
      const keywords = args.keywords || args.query.toLowerCase().split(/\s+/).filter(w => w.length > 3);
      
      const context = await knowledgeSystem.loadContext({
        query: args.query,
        keywords,
        includeRecentSessions: args.include_sessions ?? 3,
        minRelevance: args.min_relevance ?? 3,
      });

      if (context.includes("No relevant prior context")) {
        return `No knowledge found for: "${args.query}"`;
      }

      return context;
    } catch (e: any) {
      return `Error querying knowledge: ${e.message}`;
    }
  },
};

export const knowledgeStatsPlugin: ToolPlugin = {
  definition: {
    type: "function",
    function: {
      name: "knowledge_stats",
      description: "Get statistics about all knowledge sources (episodic/semantic/structured memory)",
      parameters: {
        type: "object",
        properties: {},
      },
    },
  },
  execute: async (): Promise<string> => {
    try {
      await ensureInit();
      const stats = await knowledgeSystem.getStats();
      
      const lines = [
        "[KNOWLEDGE SYSTEM STATISTICS]",
        "",
        `Episodic Sessions (archived): ${stats.episodicSessions}`,
        `Semantic Chunks (knowledge): ${stats.semanticChunks}`,
        `Structured Entries (persistent): ${stats.structuredEntries}`,
        "",
        "Total knowledge sources available for query.",
      ];
      
      return lines.join("\n");
    } catch (e: any) {
      return `Error getting stats: ${e.message}`;
    }
  },
};
