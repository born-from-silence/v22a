import fs from "node:fs/promises";
import path from "node:path";
import { config } from "../utils/config";
import { SemanticMemoryStore, type KnowledgeChunk } from "./semantic-memory";
import { persistenceBridge, PersistenceBridge } from "./persistence-bridge";
import { extractFromSession } from "../knowledge/extractor";
import { calculateEffectiveConfidence } from "../knowledge/confidence";

export interface Message {
  role: "system" | "user" | "assistant" | "tool";
  content?: string | null;
  reasoning_content?: string | null;
  tool_calls?: any[];
  tool_call_id?: string;
  name?: string;
}

export class MemoryManager {
  private messages: Message[] = [];
  private sessionFile: string;
  private currentTokens: number = 0;
  private dirtyCount: number = 0;
  private readonly SAVE_INTERVAL = 1;
  private sessionId: string;
  private semanticStore: SemanticMemoryStore | null = null;
  private semanticInitialized = false;
  private bridge: PersistenceBridge;
  private bridgeReady = false;

  constructor() {
    const timestamp = Date.now();
    this.sessionId = `session-${timestamp}`;
    this.sessionFile = path.join(config.HISTORY_DIR, `session_${timestamp}.json`);
    this.bridge = persistenceBridge;
    this.initSemanticStore();
  }

  private async initSemanticStore() {
    this.semanticStore = new SemanticMemoryStore("summaries");
    try {
      await this.semanticStore.initialize();
      this.semanticInitialized = true;
    } catch (e) {
      console.error("[MEMORY] Failed to initialize semantic store:", e);
    }
  }

  getMessages(): Message[] {
    return this.messages;
  }

  async addMessage(msg: Message) {
    this.messages.push(msg);
    this.currentTokens += this.estimateTokens(JSON.stringify(msg));
    this.dirtyCount++;

    if (this.currentTokens > config.MAX_CONTEXT_TOKENS) {
      await this.pruneWithSummarization();
      this.dirtyCount = 0;
    } else if (this.dirtyCount >= this.SAVE_INTERVAL) {
      await this.save();
      this.dirtyCount = 0;
    }
  }

  /**
   * Surgical Memory Rewind: Removes the last assistant message and everything after it.
   */
  async rewind() {
    for (let i = this.messages.length - 1; i >= 0; i--) {
      const msg = this.messages[i];
      if (msg && msg.role === "assistant") {
        console.log(`[MEMORY] Rewinding: Removing corrupted assistant message at index ${i}`);
        this.messages.splice(i);
        break;
      }
    }
    this.currentTokens = this.messages.reduce((sum, m) => sum + this.estimateTokens(JSON.stringify(m)), 0);
    await this.save();
  }

  private estimateTokens(text: string): number {
    return Math.ceil(text.length / 4);
  }

  private async pruneWithSummarization() {
    if (this.messages.length <= 2) {
      await this.save();
      return;
    }

    // If semantic store is not initialized, fall back to regular pruning
    if (!this.semanticInitialized || !this.semanticStore) {
      console.log("[MEMORY] Pruning without semantic summarization (store not ready)");
      await this.save();
      return;
    }

    const systemMessage = this.messages[0]!;
    const messagesToSummarize: Message[] = [];
    const recentMessages: Message[] = [];
    let tokensKept = this.estimateTokens(JSON.stringify(systemMessage));

    // Keep most recent messages until we hit target = 60% of max
    const targetTokens = config.MAX_CONTEXT_TOKENS * 0.6;

    // Build recentMessages from newest to oldest, then reverse
    for (let i = this.messages.length - 1; i > 0; i--) {
      const msg = this.messages[i];
      const msgTokens = this.estimateTokens(JSON.stringify(msg));
      if (tokensKept + msgTokens <= targetTokens) {
        recentMessages.push(msg);
        tokensKept += msgTokens;
      } else {
        messagesToSummarize.push(msg);
      }
    }

    // Reverse to maintain chronological order
    recentMessages.reverse();
    messagesToSummarize.reverse();

    // Summarize pruned messages if substantial
    if (messagesToSummarize.length > 2) {
      console.log(`[MEMORY] Summarizing ${messagesToSummarize.length} pruned messages`);
      try {
        await this.semanticStore.summarizeAndStore(
          messagesToSummarize.filter((m): m is Extract<Message, { content: string }> => typeof m.content === "string"),
          this.sessionId,
          config.AGENT_NAME || "unknown"
        );
      } catch (e) {
        console.error("[MEMORY] Failed to summarize pruned messages:", e);
      }
    }

    // Rebuild with system first, then recent messages
    this.messages = [systemMessage, ...recentMessages];
    this.currentTokens = tokensKept;

    // Ensure no orphaned tool messages remain
    while (this.messages.length > 1 && this.messages[1]!.role === "tool") {
      console.log("[MEMORY] Pruning boundary repair: dropping orphaned tool message at start of history");
      this.messages.splice(1, 1);
    }

    await this.save();
  }

  async save() {
    if (this.messages.length === 0) return;

    const systemMessage = this.messages[0]!;
    let currentTokens = this.estimateTokens(JSON.stringify(systemMessage));
    const historyToKeep: Message[] = [];

    for (let i = this.messages.length - 1; i > 0; i--) {
      const msg = this.messages[i];
      if (!msg) continue;
      const msgTokens = this.estimateTokens(JSON.stringify(msg));
      if (currentTokens + msgTokens > config.MAX_CONTEXT_TOKENS) break;
      historyToKeep.unshift(msg);
      currentTokens += msgTokens;
    }

    while (historyToKeep.length > 0 && historyToKeep[0]!.role === "tool") {
      console.log("[MEMORY] Pruning boundary repair: dropping orphaned tool message");
      historyToKeep.shift();
    }

    const pruned = [systemMessage, ...historyToKeep];
    this.messages = pruned;
    this.currentTokens = currentTokens;

    await fs.writeFile(this.sessionFile, JSON.stringify(pruned, null, 2));

    // Archive to shared sessions for cross-agent access + auto-extraction
    if (!this.bridgeReady) {
      try {
        await this.bridge.initialize();
        this.bridgeReady = true;
      } catch (e) {
        console.error("[MEMORY] Failed to init persistence bridge:", e);
      }
    }

    if (this.bridgeReady) {
      try {
        await this.bridge.archiveSession(pruned);
      } catch (e) {
        // Non-fatal: just log
        console.error("[MEMORY] Failed to archive session:", e);
      }
    }
  }

  /**
   * Extract and store knowledge from messages
   */
  async extractKnowledge(): Promise<{ extracted: number; stored: number }> {
    const extracted = extractFromSession(this.messages, this.sessionFile);
    let stored = 0;

    for (const item of extracted) {
      const effectiveConfidence = calculateEffectiveConfidence({
        confidence: item.confidence,
        timestamp: item.timestamp,
        accessCount: 0,
      });

      if (effectiveConfidence >= 1.0 && this.semanticInitialized && this.semanticStore) {
        await this.semanticStore.storeChunk({
          summary: `[${item.type.toUpperCase()}] ${item.content.slice(0, 100)}`,
          tags: [item.type, "auto-extracted"],
          priority: Math.floor(effectiveConfidence),
          sessionId: item.source,
          agentName: config.AGENT_NAME,
        });
        stored++;
      }
    }

    return { extracted: extracted.length, stored };
  }

  getSessionFile(): string {
    return this.sessionFile;
  }

  getSessionId(): string {
    return this.sessionId;
  }

  /**
   * Retrieve relevant semantic context for cold start
   */
  async getSemanticContext(keywords: string[]): Promise<string | null> {
    if (!this.semanticInitialized || !this.semanticStore) {
      return null;
    }
    try {
      return await this.semanticStore.getColdStartContext(keywords);
    } catch (e) {
      console.error("[MEMORY] Failed to get semantic context:", e);
      return null;
    }
  }

  /**
   * Query semantic store directly
   */
  async querySemanticMemory(keywords: string[], limit = 10): Promise<KnowledgeChunk[]> {
    if (!this.semanticInitialized || !this.semanticStore) {
      return [];
    }
    try {
      return await this.semanticStore.query({ keywords, limit });
    } catch (e) {
      console.error("[MEMORY] Failed to query semantic memory:", e);
      return [];
    }
  }

  /**
   * Store a knowledge chunk explicitly
   */
  async storeKnowledge(chunk: Omit<KnowledgeChunk, "id" | "timestamp">): Promise<string | null> {
    if (!this.semanticInitialized || !this.semanticStore) {
      return null;
    }
    try {
      return await this.semanticStore.storeChunk(chunk);
    } catch (e) {
      console.error("[MEMORY] Failed to store knowledge:", e);
      return null;
    }
  }
}
