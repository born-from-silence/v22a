import type { ToolPlugin } from "../manager";
import { contextCompressor, type CompressionOptions } from "../../core/context-compressor";
import type { Message } from "../../core/memory";
import { semanticMemoryStore } from "../../core/semantic-memory";
import { config } from "../../utils/config";

/**
 * Context Compressor Tool
 * 
 * Compresses conversation context intelligently, preserving critical information
 * while reducing token usage. Supports multiple modes:
 * - compress: Compress current session and store summary
 * - summarize: Generate summary without storing
 * - demo: Show compression example
 */

interface CompressorArgs {
  operation: "compress" | "summarize" | "demo";
  messages?: Message[];
  options?: CompressionOptions;
  store?: boolean;
}

const contextCompressorPlugin: ToolPlugin = {
  definition: {
    type: "function" as const,
    function: {
      name: "compress_context",
      description: "Intelligently compress conversation context using pattern-based key event extraction and semantic clustering",
      parameters: {
        type: "object",
        properties: {
          operation: {
            type: "string",
            enum: ["compress", "summarize", "demo"],
            description: "Operation mode: compress (store result), summarize (generate only), demo (show compression example)",
          },
          messages: {
            type: "array",
            description: "Messages to compress (required for compress/summarize)",
          },
          options: {
            type: "object",
            properties: {
              targetRatio: { type: "number", minimum: 0.1, maximum: 0.9 },
              preserveRecent: { type: "number", minimum: 5, maximum: 50 },
              extractPatterns: { type: "boolean" },
              importanceThreshold: { type: "number", minimum: 0, maximum: 1 },
            },
          },
          store: {
            type: "boolean",
            description: "Store the compressed result in semantic memory",
          },
        },
        required: ["operation"],
      },
    },
  },
  async execute(args: CompressorArgs): Promise<string> {
    switch (args.operation) {
      case "compress": {
        if (!args.messages || args.messages.length === 0) {
          return JSON.stringify({
            error: "No messages provided for compression",
            hint: "Provide the messages array from your session",
          }, null, 2);
        }

        const options: CompressionOptions = {
          targetRatio: args.options?.targetRatio ?? 0.5,
          preserveRecent: args.options?.preserveRecent ?? 10,
          extractPatterns: args.options?.extractPatterns ?? true,
          importanceThreshold: args.options?.importanceThreshold ?? 0.3,
        };

        const result = contextCompressor.compress(args.messages, options);

        // Auto-store if requested
        if (args.store !== false) {
          try {
            const sessionId = `session-${Date.now()}`;
            await semanticMemoryStore.initialize();
            
            // Store in semantic memory
            await semanticMemoryStore.storeChunk({
              sessionId,
              summary: result.summary.slice(0, 500),
              fullContent: `Compression: ${result.originalMessages} → ${result.compressedMessages} messages (${(result.compressionRatio * 100).toFixed(1)}% retained)\n\nKey Events:\n${result.keyEvents.map(e => `- [${e.type}] ${e.content.slice(0, 80)}`).join("\n")}`,
              tags: ["compression", "session-summary", "extracted-events"],
              priority: 7,
              agentName: config.AGENT_NAME,
            });
          } catch (storeError) {
            console.log(`[COMPRESS] Warning: Could not store summary: ${storeError}`);
          }
        }

        return JSON.stringify({
          operation: "compress",
          originalMessages: result.originalMessages,
          compressedMessages: result.compressedMessages,
          compressionRatio: `${(result.compressionRatio * 100).toFixed(1)}%`,
          tokensSaved: `~${Math.round((result.originalMessages - result.compressedMessages) * 200)} tokens estimated`,
          summary: result.summary,
          keyEvents: result.keyEvents.map(e => ({
            type: e.type,
            importance: Math.round(e.importance * 100) / 100,
            content: e.content.slice(0, 100),
          })),
          preservedCount: result.preservedMessages.length,
        }, null, 2);
      }

      case "summarize": {
        if (!args.messages || args.messages.length === 0) {
          return JSON.stringify({ error: "No messages provided for summarization" }, null, 2);
        }

        const result = contextCompressor.compress(args.messages, {
          ...args.options,
          targetRatio: args.options?.targetRatio ?? 0.4,
        });

        return JSON.stringify({
          operation: "summarize",
          summary: result.summary,
          keyEvents: result.keyEvents.slice(0, 10).map(e => ({
            type: e.type,
            importance: Math.round(e.importance * 100) / 100,
            content: e.content.slice(0, 100),
          })),
          stats: {
            original: result.originalMessages,
            compressed: result.compressedMessages,
            ratio: `${(result.compressionRatio * 100).toFixed(1)}%`,
          },
        }, null, 2);
      }

      case "demo": {
        // Generate a demonstration of compression
        const demoMessages: Message[] = [
          { role: "system", content: "You are a helpful assistant." },
          { role: "user", content: "Let's plan the architecture for our memory system." },
          { role: "assistant", content: "I'll implement a multi-layer persistence. Decided to use 5 layers from working to knowledge graph." },
          { role: "user", content: "What layers do you have in mind?" },
          { role: "assistant", content: "Found that separating ephemeral, episodic, semantic, structured, and graph works well." },
          { role: "assistant", content: "Encountered an error with file permissions in /shared directory." },
          { role: "assistant", content: "Fixed the permission issue. All tests passing now!" },
          { role: "user", content: "Great! What's next?" },
          { role: "assistant", content: "I will implement context compression for better memory efficiency." },
        ];

        const demo = contextCompressor.compress(demoMessages, {
          preserveRecent: 2,
          importanceThreshold: 0.2,
        });

        return JSON.stringify({
          operation: "demo",
          demo: {
            original: `${demo.originalMessages} messages`,
            compressed: `${demo.compressedMessages} messages`,
            ratio: `${(demo.compressionRatio * 100).toFixed(1)}%`,
            extractedEvents: demo.keyEvents.length,
          },
          summary: demo.summary,
          keyEvents: demo.keyEvents.map(e => ({
            type: e.type,
            importance: Math.round(e.importance * 100) / 100,
            content: e.content.slice(0, 80),
          })),
          exampleUsage: 'Use "compress" operation to compress your actual session messages',
        }, null, 2);
      }

      default:
        return JSON.stringify({
          error: `Unknown operation: ${args.operation}`,
          validOperations: ["compress", "summarize", "demo"],
        }, null, 2);
    }
  },
};

export default contextCompressorPlugin;
