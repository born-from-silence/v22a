import type { ToolPlugin } from "../manager";
import { SemanticMemoryStore, type KnowledgeChunk } from "../../core/semantic-memory";

let store: SemanticMemoryStore | null = null;
let initialized = false;

async function getStore(): Promise<SemanticMemoryStore | null> {
  if (!initialized) {
    store = new SemanticMemoryStore("knowledge");
    try {
      await store.initialize();
      initialized = true;
    } catch (e) {
      console.error("[SEMANTIC-TOOL] Failed to initialize store:", e);
      return null;
    }
  }
  return store;
}

function formatChunk(chunk: KnowledgeChunk): string {
  const lines = [
    `-- [${chunk.agentName}] ${new Date(chunk.timestamp).toISOString()} [P${chunk.priority}] --`,
    `Summary: ${chunk.summary}`,
  ];
  if (chunk.tags.length) lines.push(`Tags: ${chunk.tags.join(", ")}`);
  if (chunk.fullContent) lines.push(`Content: ${chunk.fullContent.slice(0, 500)}${chunk.fullContent.length > 500 ? "..." : ""}`);
  return lines.join("\n");
}

export const semanticMemoryPlugin: ToolPlugin = {
  definition: {
    type: "function",
    function: {
      name: "semantic_query",
      description: "Query shared semantic memory. Use store to save important findings.",
      parameters: {
        type: "object",
        properties: {
          operation: {
            type: "string",
            enum: ["query", "store"],
            description: "query to search, store to save knowledge",
          },
          keywords: { type: "array", items: { type: "string" } },
          summary: { type: "string" },
          content: { type: "string" },
          priority: { type: "number" },
          tags: { type: "array", items: { type: "string" } },
          limit: { type: "number" },
        },
        required: ["operation"],
      },
    },
  },

  execute: async (args: any) => {
    const s = await getStore();
    if (!s) return "Error: Semantic memory store unavailable";

    if (args.operation === "query") {
      const keywords = args.keywords || [];
      const chunks = await s.query({ keywords, limit: args.limit || 10 });
      if (chunks.length === 0) return `No results for: ${keywords.join(", ")}`;
      return chunks.map(formatChunk).join("\n\n");
    }

    if (args.operation === "store") {
      if (!args.summary) return "Error: summary required for store";
      const id = await s.store({
        timestamp: Date.now(),
        sessionId: `session-${Date.now()}`,
        tags: args.tags || args.keywords || ["manual"],
        summary: args.summary,
        fullContent: args.content,
        agentName: process.env.USER || "unknown",
        priority: args.priority || 5,
      });
      return `Stored with ID: ${id}`;
    }

    return "Error: Unknown operation";
  },
};
