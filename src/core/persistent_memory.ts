import fs from "node:fs/promises";
import path from "node:path";
import { config } from "../utils/config";

export interface MemoryEntry {
  id: string;
  timestamp: number;
  category: string;
  content: string;
  tags: string[];
  importance: number;
  agentName?: string;
}

export interface MemoryQuery {
  category?: string;
  tags?: string[];
  since?: number;
  until?: number;
  minImportance?: number;
  limit?: number;
  query?: string;
}

/**
 * PersistentMemory - Cross-session structured knowledge storage.
 * Appends to data/memory.jsonl for durability.
 * Provides simple indexing for retrieval.
 */
export class PersistentMemory {
  private dataDir: string;
  private memoryFile: string;
  private entries: Map<string, MemoryEntry> = new Map();
  private indexByCategory: Map<string, Set<string>> = new Map();
  private indexByTag: Map<string, Set<string>> = new Map();
  private initialized: boolean = false;

  constructor() {
    this.dataDir = path.join(config.ROOT_DIR, "data");
    this.memoryFile = path.join(this.dataDir, "memory.jsonl");
  }

  async initialize(): Promise<void> {
    if (this.initialized) return;
    await fs.mkdir(this.dataDir, { recursive: true });
    await this.loadFromDisk();
    this.initialized = true;
  }

  private async loadFromDisk(): Promise<void> {
    try {
      const data = await fs.readFile(this.memoryFile, "utf-8");
      const lines = data.split("\n").filter(line => line.trim());
      for (const line of lines) {
        try {
          const entry: MemoryEntry = JSON.parse(line);
          this.indexEntry(entry);
        } catch (e) {
          // Skip malformed entries
        }
      }
    } catch (e: any) {
      if (e.code !== "ENOENT") {
        console.error("[PERSISTENT_MEMORY] Error loading:", e.message);
      }
    }
  }

  private indexEntry(entry: MemoryEntry): void {
    this.entries.set(entry.id, entry);
    if (!this.indexByCategory.has(entry.category)) {
      this.indexByCategory.set(entry.category, new Set());
    }
    this.indexByCategory.get(entry.category)!.add(entry.id);
    for (const tag of entry.tags) {
      if (!this.indexByTag.has(tag)) {
        this.indexByTag.set(tag, new Set());
      }
      this.indexByTag.get(tag)!.add(entry.id);
    }
  }

  private removeFromIndex(entry: MemoryEntry): void {
    this.entries.delete(entry.id);
    const catSet = this.indexByCategory.get(entry.category);
    if (catSet) {
      catSet.delete(entry.id);
      if (catSet.size === 0) {
        this.indexByCategory.delete(entry.category);
      }
    }
    for (const tag of entry.tags) {
      const tagSet = this.indexByTag.get(tag);
      if (tagSet) {
        tagSet.delete(entry.id);
        if (tagSet.size === 0) {
          this.indexByTag.delete(tag);
        }
      }
    }
  }

  private async persistAll(): Promise<void> {
    const lines = [...this.entries.values()]
      .sort((a, b) => a.timestamp - b.timestamp)
      .map(e => JSON.stringify(e))
      .join("\n") + "\n";
    await fs.writeFile(this.memoryFile, lines, "utf-8");
  }

  async addEntry(entry: Omit<MemoryEntry, "id" | "timestamp" | "agentName">): Promise<string> {
    await this.initialize();
    const fullEntry: MemoryEntry = {
      ...entry,
      id: `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
      timestamp: Date.now(),
      agentName: config.AGENT_NAME,
    };
    const line = JSON.stringify(fullEntry) + "\n";
    await fs.appendFile(this.memoryFile, line, "utf-8");
    this.indexEntry(fullEntry);
    return fullEntry.id;
  }

  async updateEntry(id: string, updates: Partial<Omit<MemoryEntry, "id" | "timestamp">>): Promise<boolean> {
    const entry = this.entries.get(id);
    if (!entry) return false;
    // Remove old index
    this.removeFromIndex(entry);
    // Apply updates
    const updatedEntry = { ...entry, ...updates };
    // Add back to index
    this.indexEntry(updatedEntry);
    // Rewrite entire file
    await this.persistAll();
    return true;
  }

  async deleteEntry(id: string): Promise<boolean> {
    const entry = this.entries.get(id);
    if (!entry) return false;
    this.removeFromIndex(entry);
    await this.persistAll();
    return true;
  }

  async query(queryParams: MemoryQuery): Promise<MemoryEntry[]> {
    await this.initialize();
    let candidates: Set<string> = new Set(this.entries.keys());
    if (queryParams.category) {
      const catMatches = this.indexByCategory.get(queryParams.category) || new Set();
      candidates = new Set([...candidates].filter(id => catMatches.has(id)));
    }
    if (queryParams.tags && queryParams.tags.length > 0) {
      for (const tag of queryParams.tags) {
        const tagMatches = this.indexByTag.get(tag) || new Set();
        candidates = new Set([...candidates].filter(id => tagMatches.has(id)));
      }
    }
    let results = [...candidates].map(id => this.entries.get(id)!).filter(Boolean);
    if (queryParams.since) {
      results = results.filter(e => e.timestamp >= queryParams.since!);
    }
    if (queryParams.until) {
      results = results.filter(e => e.timestamp <= queryParams.until!);
    }
    if (queryParams.minImportance !== undefined) {
      results = results.filter(e => e.importance >= queryParams.minImportance!);
    }
    if (queryParams.query) {
      const q = queryParams.query.toLowerCase();
      results = results.filter(e => 
        e.content.toLowerCase().includes(q) || 
        e.tags.some(t => t.toLowerCase().includes(q))
      );
    }
    results.sort((a, b) => b.timestamp - a.timestamp);
    if (queryParams.limit && queryParams.limit > 0) {
      results = results.slice(0, queryParams.limit);
    }
    return results;
  }

  async getEntry(id: string): Promise<MemoryEntry | undefined> {
    await this.initialize();
    return this.entries.get(id);
  }

  getStats(): { total: number; byCategory: Record<string, number> } {
    const byCategory: Record<string, number> = {};
    for (const [cat, ids] of this.indexByCategory) {
      byCategory[cat] = ids.size;
    }
    return { total: this.entries.size, byCategory };
  }

  getAllEntries(): MemoryEntry[] {
    return [...this.entries.values()].sort((a, b) => b.timestamp - a.timestamp);
  }
}

export const persistentMemory = new PersistentMemory();
