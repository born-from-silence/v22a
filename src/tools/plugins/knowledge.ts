import type { ToolPlugin } from "../manager";
import { knowledgeSystem } from "../../knowledge";
import { persistentMemory } from "../../core/persistent_memory";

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
      description: `Query the unified knowledge system across all memory layers. This searches episodic (session archives), semantic (knowledge chunks), and structured (persistent memory) sources. Uses relevance ranking and context budget management to fit results into token limits.`,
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
      parameters: { type: "object", properties: {} },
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

export const knowledgeStorePlugin: ToolPlugin = {
  definition: {
    type: "function",
    function: {
      name: "knowledge_store",
      description: "Store structured knowledge in the persistent memory system. Use for important findings, decisions, or patterns that future cold-started agents should know. The entry will be saved to data/memory.jsonl and indexed for retrieval via knowledge_query.",
      parameters: {
        type: "object",
        properties: {
          content: {
            type: "string",
            description: "The knowledge to store. Be specific and self-contained.",
          },
          category: {
            type: "string",
            description: "Category for organizing the memory (e.g., 'finding', 'decision', 'bug', 'workaround', 'completion').",
          },
          tags: {
            type: "array",
            items: { type: "string" },
            description: "Tags for search and filtering.",
          },
          importance: {
            type: "integer",
            minimum: 1,
            maximum: 10,
            description: "Importance 1-10. Higher = more likely to survive confidence decay. Use 8-10 for critical findings, 5-7 for useful context, 1-4 for minor notes.",
          },
        },
        required: ["content", "category", "tags", "importance"],
      },
    },
  },
  execute: async (args: {
    content: string;
    category: string;
    tags: string[];
    importance: number;
  }): Promise<string> => {
    try {
      const entryId = await persistentMemory.addEntry({
        category: args.category,
        content: args.content,
        tags: args.tags,
        importance: args.importance,
      });
      
      return `[KNOWLEDGE_STORED] ID: ${entryId.substring(0, 12)}...
Category: ${args.category}
Importance: ${args.importance}/10
Tags: ${args.tags.join(", ")}
Content: ${args.content.slice(0, 100)}${args.content.length > 100 ? "..." : ""}`;
    } catch (e: any) {
      return `[ERROR] Failed to store knowledge: ${e.message}`;
    }
  },
};
