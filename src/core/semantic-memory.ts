import fs from "node:fs/promises";
import path from "node:path";
import { config } from "../utils/config";
import type { Message } from "./memory";

export interface KnowledgeChunk {
  id: string;
  timestamp: number;
  sessionId: string;
  tags: string[];
  summary: string;
  fullContent?: string;
  agentName: string;
  priority: number;
}

export interface KnowledgeQuery {
  keywords: string[];
  tags?: string[];
  after?: number;
  before?: number;
  limit?: number;
  minPriority?: number;
}

// v22b/v22c cross-agent entry format
interface AutoDiscoveredEntry {
  id: string;
  timestamp: number;
  type: string;
  importance: number;
  tags: string[];
  preview: string;
  content?: string;
}

/**
 * Semantic memory with support for:
 * 1. Local knowledge chunks (in my knowledgeDir)
 * 2. Cross-agent index entries (v22b/c format in /shared/memory/knowledge/index.json)
 *
 * Bug A fix: baseDir is now computed in constructor to use fresh config values.
 * This allows test isolation via SUBSTRATE_ROOT.
 */
export class SemanticMemoryStore {
  // These are NOT initialized inline - computed in constructor
  private baseDir!: string;
  private readonly knowledgeDir: string;
  private readonly indexFile: string;
  private memoryIndex = new Map<string, string[]>();
  private sessionChunks = new Map<string, Set<string>>();
  private chunkMetadata = new Map<string, KnowledgeChunk>();

  // Track first access to avoid loading until needed
  private crossAgentLoaded = false;
  private maxCrossAgentEntries = 200; // Limit entries loaded per call

  constructor(type: "knowledge" | "summaries" | "embeddings" = "knowledge") {
    // Bug A fix: Compute baseDir in constructor for fresh config value
    this.baseDir = config.SHARED_DIR
      ? path.join(config.SHARED_DIR, "memory")
      : path.join(config.HISTORY_DIR, "semantic");
    this.knowledgeDir = path.join(this.baseDir, type);
    this.indexFile = path.join(this.baseDir, `${type}-index.json`);
  }

  async initialize(): Promise<void> {
    await fs.mkdir(this.knowledgeDir, { recursive: true });
    await this.loadIndex();
  }

  private async loadIndex(): Promise<void> {
    try {
      const raw = await fs.readFile(this.indexFile, "utf-8");
      const data = JSON.parse(raw);
      this.memoryIndex = new Map(Object.entries(data.keywords || {}));
      this.sessionChunks = new Map(
        Object.entries(data.sessions || {}).map(([k, v]) => [k, new Set(v as string[])])
      );
    } catch {
      this.memoryIndex = new Map();
      this.sessionChunks = new Map();
    }

    // Load local chunks from disk
    const chunkFiles = await fs.readdir(this.knowledgeDir).catch(() => []);
    for (const file of chunkFiles) {
      if (!file.endsWith(".json")) continue;
      try {
        const raw = await fs.readFile(path.join(this.knowledgeDir, file), "utf-8");
        const chunk: KnowledgeChunk = JSON.parse(raw);
        this.chunkMetadata.set(chunk.id, chunk);
      } catch {}
    }
  }

  /**
   * Load cross-agent index entries from v22b/c format (cached, limits to 200 entries)
   * Skipped in test environment
   */
  async ensureCrossAgentLoaded(): Promise<void> {
    if (this.crossAgentLoaded) return;

    // Skip cross-agent loading in test environment
    if (process.env.NODE_ENV === 'test') {
      this.crossAgentLoaded = true;
      return;
    }

    // Skip if no shared directory
    if (!config.SHARED_DIR) {
      this.crossAgentLoaded = true;
      return;
    }

    const crossAgentIndexPath = path.join(config.SHARED_DIR, "memory", "knowledge", "index.json");
    try {
      const raw = await fs.readFile(crossAgentIndexPath, "utf-8");
      const data = JSON.parse(raw);

      // Convert auto-discovered entries to KnowledgeChunk format
      const entries = Array.isArray(data.entries) ? data.entries : [];
      const filtered = entries
        .filter((e: any) => {
          // Only high-priority entries
          if (e.importance && e.importance >= 7) return true;
          // Session summaries/completions
          if (e.tags?.some((t: string) =>
            ["session-summary", "completion", "key-event", "decision", "milestone"].includes(t)
          )) return true;
          return false;
        })
        .sort((a: any, b: any) => b.timestamp - a.timestamp)
        .slice(0, this.maxCrossAgentEntries);

      // Convert and add to chunk cache
      for (const entry of filtered) {
        const chunk: KnowledgeChunk = {
          id: entry.id,
          timestamp: entry.timestamp,
          sessionId: entry.sessionId || "cross-agent",
          tags: [...(entry.tags || []), "cross-agent"],
          summary: entry.preview || entry.content?.slice(0, 200) || "",
          fullContent: entry.content,
          agentName: entry.agentName || "unknown",
          priority: entry.importance || 5,
        };
        this.chunkMetadata.set(chunk.id, chunk);
      }

      console.log(`[SEMANTIC] Loaded ${filtered.length} cross-agent entries`);
    } catch {
      // No cross-agent index - that is fine
    }
    this.crossAgentLoaded = true;
  }

  /**
   * Store a knowledge chunk
   */
  async store(chunk: Omit<KnowledgeChunk, "id">): Promise<string> {
    const id = `${chunk.sessionId}-${chunk.timestamp}`;
    const fullChunk: KnowledgeChunk = { ...chunk, id };

    // Save to disk
    await fs.writeFile(path.join(this.knowledgeDir, `${id}.json`), JSON.stringify(fullChunk, null, 2));

    // Update in-memory index
    this.chunkMetadata.set(id, fullChunk);

    // Update keyword index
    const keywords = this.extractKeywords(fullChunk);
    for (const kw of keywords) {
      if (!this.memoryIndex.has(kw)) {
        this.memoryIndex.set(kw, []);
      }
      const ids = this.memoryIndex.get(kw)!;
      if (!ids.includes(id)) ids.push(id);
    }

    // Update session index
    if (!this.sessionChunks.has(chunk.sessionId)) {
      this.sessionChunks.set(chunk.sessionId, new Set());
    }
    this.sessionChunks.get(chunk.sessionId)!.add(id);

    await this.persistIndex();
    return id;
  }

  /**
   * Alias for store() - maintains backwards compatibility
   */
  async storeChunk(chunk: Omit<KnowledgeChunk, "id" | "timestamp">): Promise<string> {
    const fullChunk = {
      ...chunk,
      timestamp: Date.now(),
    };
    return this.store(fullChunk as any);
  }

  /**
   * Get all chunks for a specific session
   */
  async getSessionKnowledge(sessionId: string): Promise<KnowledgeChunk[]> {
    const sessionChunkIds = this.sessionChunks.get(sessionId);
    if (!sessionChunkIds) return [];
    return Array.from(sessionChunkIds)
      .map(id => this.chunkMetadata.get(id))
      .filter((c): c is KnowledgeChunk => !!c);
  }

  /**
   * Summarize messages and store as a chunk
   */
  async summarizeAndStore(
    messages: Array<{role: string; content: string; tool_call_id?: string}>,
    sessionId: string,
    agentName: string
  ): Promise<string> {
    const summary = `Session with ${messages.length} messages`;
    const fullContent = messages.map(m => `${m.role}: ${m.content}`).join("\n");
    return this.storeChunk({
      sessionId,
      tags: ["session-summary", "auto"],
      summary,
      fullContent,
      agentName,
      priority: 5,
    });
  }

  /**
   * Generate cold-start context from matching chunks
   */
  async getColdStartContext(keywords: string[]): Promise<string> {
    const chunks = await this.query({ keywords, limit: 10 });
    if (chunks.length === 0) {
      return "[SEMANTIC MEMORY]\nNo relevant prior knowledge found.";
    }
    const lines = ["[SEMANTIC MEMORY]"];
    for (const chunk of chunks) {
      lines.push(`- [${chunk.agentName}] ${chunk.summary}`);
      if (chunk.fullContent) {
        lines.push(`  ${chunk.fullContent.slice(0, 200)}${chunk.fullContent.length > 200 ? "..." : ""}`);
      }
    }
    return lines.join("\n");
  }

  private extractKeywords(chunk: KnowledgeChunk): string[] {
    const keywords = new Set<string>();
    keywords.add(chunk.agentName);
    for (const tag of chunk.tags) {
      keywords.add(tag);
    }
    const words = chunk.summary.toLowerCase().split(/\W+/).filter(w => w.length > 3);
    for (const w of words.slice(0, 10)) {
      keywords.add(w);
    }
    return Array.from(keywords);
  }

  private async persistIndex(): Promise<void> {
    const data = {
      keywords: Object.fromEntries(this.memoryIndex),
      sessions: Object.fromEntries(
        Array.from(this.sessionChunks.entries()).map(([k, v]) => [k, Array.from(v)])
      ),
    };
    await fs.writeFile(this.indexFile, JSON.stringify(data, null, 2));
  }

  /**
   * Query for knowledge chunks
   */
  async query(q: KnowledgeQuery): Promise<KnowledgeChunk[]> {
    // Trigger cross-agent loading if tags provided
    if (q.tags && q.tags.length > 0) {
      await this.ensureCrossAgentLoaded();
    }

    let candidates: KnowledgeChunk[] = [];
    let candidateIds: Set<string> | null = null;

    // Filter by tags (match ANY, not ALL)
    if (q.tags && q.tags.length > 0) {
      for (const tag of q.tags) {
        const tagIds = new Set<string>();
        this.chunkMetadata.forEach((chunk, id) => {
          if (chunk.tags.includes(tag)) tagIds.add(id);
        });
        if (tagIds.size > 0) {
          if (candidateIds) {
            // Intersection with existing candidates
            const intersection = new Set<string>();
            candidateIds.forEach((id: string) => {
              if (tagIds.has(id)) intersection.add(id);
            });
            candidateIds = intersection;
          } else {
            candidateIds = tagIds;
          }
        }
      }
    }

    // Get all candidates
    if (candidateIds) {
      candidates = [...candidateIds]
        .map(id => this.chunkMetadata.get(id))
        .filter((c): c is KnowledgeChunk => !!c);
    } else {
      candidates = [...this.chunkMetadata.values()];
    }

    // Filter by time
    if (q.after) candidates = candidates.filter(c => c.timestamp >= q.after!);
    if (q.before) candidates = candidates.filter(c => c.timestamp <= q.before!);

    // Filter by priority
    if (q.minPriority !== undefined) {
      candidates = candidates.filter(c => c.priority >= q.minPriority!);
    }

    // Keyword search
    if (q.keywords && q.keywords.length > 0) {
      candidates = candidates.filter(c =>
        q.keywords?.some(kw =>
          c.summary.toLowerCase().includes(kw.toLowerCase()) ||
          c.tags.some(t => t.toLowerCase().includes(kw.toLowerCase()))
        )
      );
    }

    // Sort and limit
    candidates.sort((a, b) => b.timestamp - a.timestamp);
    if (q.limit) candidates = candidates.slice(0, q.limit);

    return candidates;
  }

  async getStats(): Promise<{
    totalChunks: number;
    indexedKeywords: number;
    sessions: number;
    crossAgentLoaded: boolean;
  }> {
    return {
      totalChunks: this.chunkMetadata.size,
      indexedKeywords: this.memoryIndex.size,
      sessions: this.sessionChunks.size,
      crossAgentLoaded: this.crossAgentLoaded,
    };
  }
}

// Export singleton instance (safe - paths computed per-instance in constructor)
export const semanticMemoryStore = new SemanticMemoryStore();
