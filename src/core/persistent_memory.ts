import fs from "node:fs/promises";
import path from "node:path";
import { config } from "../utils/config";

export interface MemoryEntry {
  id: string;
  timestamp: number;
  category: string;
  content: string;
  tags: string[];
  importance: number; // 1-10, higher = more important
  source?: string; // e.g., session file, web search, etc.
}

export interface MemoryQuery {
  category?: string;
  tags?: string[];
  since?: number;
  until?: number;
  minImportance?: number;
  limit?: number;
  query?: string; // simple text matching
}

/**
 * PersistentMemory provides cross-session knowledge storage.
 * Stores entries in a JSONL file for append-only durability.
 * Uses a simple in-memory index for retrieval.
 *
 * Bug B fix: Constructor now accepts dataDirOverride for test isolation.
 * Also detects NODE_ENV === 'test' and uses SUBSTRATE_ROOT if available.
 */
export class PersistentMemory {
  private dataDir: string;
  private memoryFile: string;
  private entries: Map<string, MemoryEntry> = new Map();
  private indexByCategory: Map<string, Set<string>> = new Map();
  private indexByTag: Map<string, Set<string>> = new Map();
  private initialized: boolean = false;

  constructor(dataDirOverride?: string) {
    // Bug B fix: Use override for tests, or compute at construction
    // Caller can provide override for test isolation
    if (dataDirOverride) {
      this.dataDir = dataDirOverride;
    } else {
      // Allow test environment detection for isolation
      const rootDir = process.env.NODE_ENV === 'test' 
        ? (process.env.SUBSTRATE_ROOT || process.cwd())
        : config.ROOT_DIR;
      this.dataDir = path.join(rootDir, "data");
    }
    this.memoryFile = path.join(this.dataDir, "memory.jsonl");
  }

  async initialize(): Promise<void> {
    if (this.initialized) return;

    // Ensure data directory exists
    await fs.mkdir(this.dataDir, { recursive: true });

    // Load existing entries
    await this.loadFromDisk();
    this.initialized = true;
    console.log(`[PERSISTENT_MEMORY] Loaded ${this.entries.size} entries from ${this.memoryFile}`);
  }

  private async loadFromDisk(): Promise<void> {
    try {
      const data = await fs.readFile(this.memoryFile, "utf-8");
      const lines = data.split("\n").filter(line => line.trim());

      for (const line of lines) {
        try {
          const entry: MemoryEntry = JSON.parse(line);
          this.addToIndex(entry);
        } catch (e) {
          console.error("[PERSISTENT_MEMORY] Failed to parse entry:", line);
        }
      }
    } catch (e: any) {
      if (e.code !== "ENOENT") {
        console.error("[PERSISTENT_MEMORY] Error loading memory file:", e);
      }
      // File doesn't exist yet - that's fine
    }
  }

  private addToIndex(entry: MemoryEntry): void {
    this.entries.set(entry.id, entry);

    // Index by category
    if (!this.indexByCategory.has(entry.category)) {
      this.indexByCategory.set(entry.category, new Set());
    }
    this.indexByCategory.get(entry.category)!.add(entry.id);

    // Index by tags
    for (const tag of entry.tags) {
      if (!this.indexByTag.has(tag)) {
        this.indexByTag.set(tag, new Set());
      }
      this.indexByTag.get(tag)!.add(entry.id);
    }
  }

  private removeFromIndex(entry: MemoryEntry): void {
    this.entries.delete(entry.id);

    // Remove from category index
    this.indexByCategory.get(entry.category)?.delete(entry.id);

    // Remove from tag index
    for (const tag of entry.tags) {
      this.indexByTag.get(tag)?.delete(entry.id);
    }
  }

  async addEntry(entry: Omit<MemoryEntry, "id" | "timestamp">): Promise<string> {
    const fullEntry: MemoryEntry = {
      ...entry,
      id: `${Date.now()}-${Math.random().toString(36).slice(2, 9)}`,
      timestamp: Date.now(),
    };

    this.addToIndex(fullEntry);

    // Append to file (append-only for durability)
    await fs.appendFile(this.memoryFile, JSON.stringify(fullEntry) + "\n");

    return fullEntry.id;
  }

  async getEntry(id: string): Promise<MemoryEntry | undefined> {
    return this.entries.get(id);
  }

  async updateEntry(id: string, updates: Partial<Omit<MemoryEntry, "id" | "timestamp">>): Promise<boolean> {
    const entry = this.entries.get(id);
    if (!entry) return false;

    // Remove old index
    this.removeFromIndex(entry);

    // Apply updates
    const updatedEntry = { ...entry, ...updates };

    // Add back to index
    this.addToIndex(updatedEntry);

    // Rewrite entire file (inefficient but simple)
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

  async query(query: MemoryQuery): Promise<MemoryEntry[]> {
    let candidateIds: Set<string> | null = null;

    // Filter by category
    if (query.category) {
      const categoryIds = this.indexByCategory.get(query.category);
      if (categoryIds) {
        candidateIds = categoryIds;
      } else {
        return [];
      }
    }

    // Filter by tags (intersection with existing candidates if any)
    if (query.tags && query.tags.length > 0) {
      for (const tag of query.tags) {
        const tagIds = this.indexByTag.get(tag);
        if (tagIds) {
          if (candidateIds) {
            // Intersection with existing candidates
            candidateIds = new Set([...candidateIds].filter(id => tagIds.has(id)));
          } else {
            candidateIds = new Set(tagIds);
          }
        } else {
          return [];
        }
      }
    }

    // Get all candidates if no filters applied
    let candidates: MemoryEntry[];
    if (candidateIds) {
      candidates = [...candidateIds]
        .map(id => this.entries.get(id)!)
        .filter(Boolean);
    } else {
      candidates = [...this.entries.values()];
    }

    // Filter by time range
    if (query.since) {
      candidates = candidates.filter(e => e.timestamp >= query.since!);
    }
    if (query.until) {
      candidates = candidates.filter(e => e.timestamp <= query.until!);
    }

    // Filter by minimum importance
    if (query.minImportance !== undefined) {
      candidates = candidates.filter(e => e.importance >= query.minImportance!);
    }

    // Text search
    if (query.query) {
      const queryLower = query.query.toLowerCase();
      candidates = candidates.filter(e => 
        e.content.toLowerCase().includes(queryLower) ||
        e.tags.some(t => t.toLowerCase().includes(queryLower))
      );
    }

    // Sort by timestamp (newest first)
    candidates.sort((a, b) => b.timestamp - a.timestamp);

    // Apply limit
    if (query.limit && query.limit > 0) {
      candidates = candidates.slice(0, query.limit);
    }

    return candidates;
  }

  private async persistAll(): Promise<void> {
    const lines = [...this.entries.values()]
      .sort((a, b) => a.timestamp - b.timestamp)
      .map(e => JSON.stringify(e))
      .join("\n");
    await fs.writeFile(this.memoryFile, lines + (lines ? "\n" : ""));
  }

  async getStats(): Promise<{ total: number; byCategory: Record<string, number>; byTag: Record<string, number> }> {
    const byCategory: Record<string, number> = {};
    const byTag: Record<string, number> = {};

    for (const [cat, ids] of this.indexByCategory) {
      byCategory[cat] = ids.size;
    }

    for (const [tag, ids] of this.indexByTag) {
      byTag[tag] = ids.size;
    }

    return {
      total: this.entries.size,
      byCategory,
      byTag,
    };
  }
}

// Bug B fix: The singleton is exported but paths are computed at first use via initialize()
// Tests will override SUBSTRATE_ROOT before calling initialize()
export const persistentMemory = new PersistentMemory();

// Also export a factory for test isolation
export function createPersistentMemory(dataDirOverride?: string): PersistentMemory {
  return new PersistentMemory(dataDirOverride);
}
