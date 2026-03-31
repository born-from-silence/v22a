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
 */
export class SemanticMemoryStore {
  private readonly baseDir = config.SHARED_DIR
    ? path.join(config.SHARED_DIR, "memory")
    : path.join(config.HISTORY_DIR, "semantic");
  private readonly knowledgeDir: string;
  private readonly indexFile: string;
  private memoryIndex = new Map<string, string[]>();
  private sessionChunks = new Map<string, Set<string>>();
  private chunkMetadata = new Map<string, KnowledgeChunk>();
  // Track first access to avoid loading until needed
  private crossAgentLoaded = false;
  private maxCrossAgentEntries = 200; // Limit entries loaded per call

  constructor(type: "knowledge" | "summaries" | "embeddings" = "knowledge") {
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
   */
  async ensureCrossAgentLoaded(): Promise<void> {
    if (this.crossAgentLoaded) return;

    const crossAgentIndexPath = path.join(this.baseDir, "knowledge", "index.json");
    
    try {
      const raw = await fs.readFile(crossAgentIndexPath, "utf-8");
      const data = JSON.parse(raw);
      
      if (data.entries && Array.isArray(data.entries)) {
        // Sort by timestamp (most recent first) and limit entries
        const entries = data.entries
          .sort((a: AutoDiscoveredEntry, b: AutoDiscoveredEntry) => b.timestamp - a.timestamp)
          .slice(0, this.maxCrossAgentEntries);
        
        let loaded = 0;
        for (const entry of entries) {
          // Skip if already exists
          if (this.chunkMetadata.has(entry.id)) continue;
          
          // Only load entries with certain tags (session-summary, key-event, etc.)
          const hasRelevantTag = entry.tags?.some((t: string) => 
            ["session-summary", "key-event", "decision", "finding", "milestone", "error", "cross-agent"].includes(t)
          ) || false;
          
          // Skip low-priority auto-discovered entries that aren't session summaries
          if (entry.type === "finding" && (entry.importance || 5) < 7 && !hasRelevantTag) continue;
          
          // Convert to KnowledgeChunk
          const chunk: KnowledgeChunk = {
            id: entry.id,
            timestamp: entry.timestamp,
            sessionId: `cross-agent-${entry.timestamp}`,
            tags: [...(entry.tags || []), `type:${entry.type}`, "auto-discovery"],
            summary: entry.preview || "No preview",
            fullContent: entry.preview,
            agentName: entry.tags?.find((t: string) => t.startsWith("v22")) || "cross-agent",
            priority: Math.min(entry.importance || 5, 10),
          };
          
          this.chunkMetadata.set(chunk.id, chunk);
          
          // Index keywords
          const keywords = this.extractKeywords(chunk.summary);
          for (const kw of keywords) {
            const set = this.memoryIndex.get(kw) || [];
            set.push(chunk.id);
            this.memoryIndex.set(kw, set);
          }
          
          // Track by session
          const sessionSet = this.sessionChunks.get(chunk.sessionId) || new Set();
          sessionSet.add(chunk.id);
          this.sessionChunks.set(chunk.sessionId, sessionSet);
          
          loaded++;
        }
        if (loaded > 0 && process.env.NODE_ENV !== 'test') {
          console.log(`[SEMANTIC] Loaded ${loaded} cross-agent entries`);
        }
      }
    } catch {}
    
    this.crossAgentLoaded = true;
  }

  private extractKeywords(text: string): string[] {
    const stopWords = new Set(["a", "an", "the", "is", "are", "was", "were", "be", "been", "being", "have", "has", "had", "do", "does", "did", "will", "would", "could", "should", "may", "might", "must", "of", "in", "for", "on", "at", "to", "from", "by", "with", "about", "into", "through", "during", "before", "after", "above", "below", "between", "under", "again", "further", "then", "once", "here", "there", "when", "where", "why", "how", "all", "each", "few", "more", "most", "other", "some", "such", "no", "nor", "not", "only", "own", "same", "so", "than", "too", "very", "just", "and", "but", "or", "yet", "as"]);
    const words = text.toLowerCase().replace(/[^a-z0-9\s]/g, " ").split(/\s+/).filter(w => w.length > 2 && !stopWords.has(w)).map(w => w.slice(0, 50));
    const freq = new Map<string, number>();
    for (const w of words) freq.set(w, (freq.get(w) || 0) + 1);
    return Array.from(freq.entries()).sort((a, b) => b[1] - a[1]).slice(0, 20).map(([w]) => w);
  }

  async storeChunk(chunk: Omit<KnowledgeChunk, "id" | "timestamp">): Promise<string> {
    const id = `chunk-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
    const fullChunk: KnowledgeChunk = { ...chunk, id, timestamp: Date.now() };
    await fs.writeFile(path.join(this.knowledgeDir, `${id}.json`), JSON.stringify(fullChunk, null, 2));

    const text = fullChunk.summary + " " + (fullChunk.fullContent || "");
    const keywords = this.extractKeywords(text);
    for (const kw of keywords) {
      const set = this.memoryIndex.get(kw) || [];
      set.push(id);
      this.memoryIndex.set(kw, set);
    }

    const sessionSet = this.sessionChunks.get(chunk.sessionId) || new Set();
    sessionSet.add(id);
    this.sessionChunks.set(chunk.sessionId, sessionSet);
    this.chunkMetadata.set(id, fullChunk);
    await this.saveIndex();
    return id;
  }

  async query(query: KnowledgeQuery): Promise<KnowledgeChunk[]> {
    // Only load cross-agent entries if tags include session-related tags
    if (query.tags?.some(t => ["session-summary", "key-event", "decision", "finding", "milestone", "error", "task", "auto-discovery", "cross-agent"].includes(t))) {
      await this.ensureCrossAgentLoaded();
    }

    // Get candidate IDs from keywords
    let candidates = new Set<string>();
    if (query.keywords.length > 0) {
      for (const kw of query.keywords) {
        const matches = this.memoryIndex.get(kw.toLowerCase()) || [];
        matches.forEach(id => candidates.add(id));
      }
    }

    const results: { chunk: KnowledgeChunk; score: number }[] = [];
    const scanned = new Set<string>();

    // First check candidate IDs from keyword index
    for (const id of candidates) {
      const chunk = this.chunkMetadata.get(id);
      if (!chunk) continue;
      if (scanned.has(chunk.id)) continue;
      scanned.add(chunk.id);

      // Apply filters
      if (query.after && chunk.timestamp < query.after) continue;
      if (query.before && chunk.timestamp > query.before) continue;
      if (query.minPriority && chunk.priority < query.minPriority) continue;
      if (query.tags && !query.tags.some(t => chunk.tags.includes(t))) continue;

      // Score
      let score = chunk.priority * 10 + chunk.timestamp / 1e12;
      const text = (chunk.summary + " " + (chunk.fullContent || "")).toLowerCase();
      for (const kw of query.keywords) {
        if (text.includes(kw.toLowerCase())) score += 5;
      }
      results.push({ chunk, score });
    }

    // If tags provided and not enough results, scan cross-agent chunks
    if (query.tags && results.length < (query.limit || 10)) {
      await this.ensureCrossAgentLoaded();
      for (const chunk of this.chunkMetadata.values()) {
        if (scanned.has(chunk.id)) continue;
        
        if (query.after && chunk.timestamp < query.after) continue;
        if (query.before && chunk.timestamp > query.before) continue;
        if (query.minPriority && chunk.priority < query.minPriority) continue;
        
        if (chunk.tags.some(t => query.tags!.includes(t))) {
          scanned.add(chunk.id);
          let score = chunk.priority * 10 + chunk.timestamp / 1e12;
          // Keyword boost
          if (query.keywords.length > 0) {
            const text = (chunk.summary + " " + (chunk.fullContent || "")).toLowerCase();
            for (const kw of query.keywords) {
              if (text.includes(kw.toLowerCase())) score += 5;
            }
          }
          results.push({ chunk, score });
        }
      }
    }

    // Only if no keywords AND no tags, scan all local chunks (not cross-agent)
    if (query.keywords.length === 0 && !query.tags) {
      for (const chunk of this.chunkMetadata.values()) {
        if (scanned.has(chunk.id)) continue;
        // Only include local chunks, not cross-agent
        if (chunk.tags.includes("auto-discovery")) continue;
        
        if (query.after && chunk.timestamp < query.after) continue;
        if (query.before && chunk.timestamp > query.before) continue;
        if (query.minPriority && chunk.priority < query.minPriority) continue;
        
        scanned.add(chunk.id);
        let score = chunk.priority * 10 + chunk.timestamp / 1e12;
        results.push({ chunk, score });
      }
    }

    results.sort((a, b) => b.score - a.score);
    return results.slice(0, query.limit || 10).map(r => r.chunk);
  }

  async getSessionKnowledge(sessionId: string, limit = 20): Promise<KnowledgeChunk[]> {
    const ids = this.sessionChunks.get(sessionId);
    if (!ids) return [];
    return Array.from(ids)
      .map(id => this.chunkMetadata.get(id))
      .filter((c): c is KnowledgeChunk => c !== undefined)
      .sort((a, b) => b.timestamp - a.timestamp)
      .slice(0, limit);
  }

  async summarizeAndStore(messages: Message[], sessionId: string, agentName: string): Promise<string | null> {
    if (messages.length === 0) return null;
    const content = messages.filter(m => (m.content?.length || 0) > 10).map(m => m.content).join("\n\n").slice(0, 5000);
    if (content.length < 100) return null;

    const tags = new Set<string>();
    const hasTool = messages.some(m => m.role === "tool" || (m.role === "assistant" && m.tool_calls));
    const hasError = /error|fail/i.test(content);
    const hasSuccess = /success|passed/i.test(content);
    if (hasTool) tags.add("tool-execution");
    if (hasError) tags.add("error");
    if (hasSuccess) tags.add("success");
    const roles = [...new Set(messages.map(m => m.role))];
    tags.add(`roles:${roles.join(",")}`);

    let priority = 3;
    if (hasError) priority += 4;
    if (hasSuccess) priority += 2;
    if (messages.length > 10) priority += 1;

    const firstMsg = messages.find(m => m.role === "user")?.content?.slice(0, 200) || "";
    const lastAssistant = [...messages].reverse().find(m => m.role === "assistant")?.content?.slice(0, 200) || "";
    const summary = [
      firstMsg ? `Task: ${firstMsg.slice(0, 100)}...` : "",
      lastAssistant ? `Result: ${lastAssistant.slice(0, 100)}...` : "",
      `Messages: ${messages.length}, Chars: ${content.length}`
    ].filter(Boolean).join(" | ");

    return this.storeChunk({ sessionId, tags: Array.from(tags), summary, fullContent: content.slice(0, 10000), agentName, priority });
  }

  async getColdStartContext(keywords: string[]): Promise<string> {
    const chunks = await this.query({ keywords, limit: 5, minPriority: 2 });
    if (chunks.length === 0) return "[SEMANTIC MEMORY] No relevant prior knowledge found.";
    const lines: string[] = ["[SEMANTIC MEMORY] Relevant prior knowledge:"];
    for (const chunk of chunks) {
      lines.push(`- [${chunk.agentName}] ${chunk.summary}`);
    }
    return lines.join("\n");
  }

  getCount(): number {
    return this.chunkMetadata.size;
  }

  private async saveIndex(): Promise<void> {
    const data = {
      keywords: Object.fromEntries(this.memoryIndex),
      sessions: Object.fromEntries(Array.from(this.sessionChunks.entries()).map(([k, v]) => [k, Array.from(v)])),
      updatedAt: Date.now(),
    };
    await fs.writeFile(this.indexFile, JSON.stringify(data, null, 2));
  }
}

export const semanticMemoryStore = new SemanticMemoryStore();
