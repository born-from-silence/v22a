/**
 * Knowledge Layer - Unified Memory Interface
 *
 * Provides a single query interface over:
 * - L1: Working memory (current session, MemoryManager)
 * - L2: Episodic memory (persistence-bridge, /shared/sessions/)
 * - L3: Semantic memory (semantic-memory, /shared/memory/)
 * - L4: Structured knowledge (persistent_memory, data/memory.jsonl)
 *
 * Handles context compression and relevance ranking.
 * Adapted from v22d's implementation for v22a integration.
 */
import fs from "node:fs/promises";
import path from "node:path";
import type { Message } from "../core/memory";
import { config } from "../utils/config";
import { extractFromSession, type ExtractedKnowledge } from "./extractor";
import { calculateEffectiveConfidence, shouldPrune } from "./confidence";

export interface MemorySource {
  source: "working" | "episodic" | "semantic" | "structured" | "extracted";
  relevance: number;
  content: string;
  timestamp?: number;
  metadata?: Record<string, any>;
}

export interface LoadContextOptions {
  query?: string;
  keywords?: string[];
  maxWorkingTokens?: number;
  maxContextTokens?: number;
  includeRecentSessions?: number;
  minRelevance?: number;
  limit?: number;
  enableAutoExtraction?: boolean;
}

export interface ContextBudget {
  working: number;
  episodic: number;
  semantic: number;
  structured: number;
  extracted: number;
}

export interface KnowledgeSystemConfig {
  sharedDir?: string;
  dataDir?: string;
  budget?: Partial<ContextBudget>;
}

export class KnowledgeSystem {
  private sharedDir: string;
  private dataDir: string;
  private defaultBudget: ContextBudget;

  constructor(cfg?: KnowledgeSystemConfig) {
    this.sharedDir = cfg?.sharedDir ?? config.SHARED_DIR;
    this.dataDir = cfg?.dataDir ?? path.join(config.ROOT_DIR, "data");
    this.defaultBudget = {
      working: cfg?.budget?.working ?? 30000,
      episodic: cfg?.budget?.episodic ?? 20000,
      semantic: cfg?.budget?.semantic ?? 30000,
      structured: cfg?.budget?.structured ?? 20000,
      extracted: cfg?.budget?.extracted ?? 15000,
    };
  }

  async loadContext(options: LoadContextOptions = {}): Promise<string> {
    const sources: MemorySource[] = [];

    const episodic = await this.loadEpisodic(options);
    if (episodic) sources.push(episodic);

    const semantic = await this.loadSemantic(options);
    sources.push(...semantic);

    const structured = await this.loadStructured(options);
    sources.push(...structured);

    // Auto-extraction from recent sessions if enabled
    if (options.enableAutoExtraction !== false) {
      const extracted = await this.extractFromRecentSessions(options);
      sources.push(...extracted);
    }

    const ranked = this.rankSources(sources, options.query, options.keywords);
    return this.packIntoBudget(ranked, options.maxContextTokens);
  }

  /**
   * Extract knowledge from a session archive
   */
  async extractFromSession(
    sessionFile: string,
    options: LoadContextOptions = {}
  ): Promise<ExtractedKnowledge[]> {
    try {
      const raw = await fs.readFile(
        path.join(this.sharedDir, "sessions", sessionFile),
        "utf-8"
      );
      const archive = JSON.parse(raw);
      return extractFromSession(archive.messages || [], sessionFile);
    } catch {
      return [];
    }
  }

  /**
   * Extract knowledge from recent sessions
   */
  private async extractFromRecentSessions(
    options: LoadContextOptions
  ): Promise<MemorySource[]> {
    const sources: MemorySource[] = [];
    const sessionsDir = path.join(this.sharedDir, "sessions");

    try {
      const files = await fs.readdir(sessionsDir);
      const sessions: { file: string; mtime: number }[] = [];

      for (const file of files) {
        if (!file.endsWith(".json")) continue;
        const stat = await fs.stat(path.join(sessionsDir, file));
        sessions.push({ file, mtime: stat.mtime.getTime() });
      }

      // Sort by modification time
      sessions.sort((a, b) => b.mtime - a.mtime);

      // Process recent sessions
      const sessionLimit = options.includeRecentSessions ?? 2;
      const recentSessions = sessions.slice(0, sessionLimit);

      for (const { file } of recentSessions) {
        const extracted = await this.extractFromSession(file, options);
        
        // Filter and score extracted knowledge
        for (const item of extracted) {
          // Apply confidence decay
          const effectiveConfidence = calculateEffectiveConfidence({
            confidence: item.confidence,
            timestamp: item.timestamp,
            type: item.type,
          });

          // Skip low-confidence items
          if (effectiveConfidence < (options.minRelevance ?? 3)) continue;

          sources.push({
            source: "extracted",
            relevance: Math.min(10, effectiveConfidence),
            content: `[${item.type.toUpperCase()}] ${item.content}`,
            timestamp: item.timestamp,
            metadata: {
              type: item.type,
              originalConfidence: item.confidence,
              effectiveConfidence,
              source: item.source,
            },
          });
        }
      }

      return sources;
    } catch {
      return [];
    }
  }

  private async loadEpisodic(
    options: LoadContextOptions
  ): Promise<MemorySource | null> {
    const sessionsDir = path.join(this.sharedDir, "sessions");
    try {
      const files = await fs.readdir(sessionsDir);
      const sessions: { file: string; mtime: Date }[] = [];

      for (const file of files) {
        if (!file.endsWith(".json")) continue;
        const stat = await fs.stat(path.join(sessionsDir, file));
        sessions.push({ file, mtime: stat.mtime });
      }

      sessions.sort((a, b) => b.mtime.getTime() - a.mtime.getTime());

      // Use limit if specified, otherwise use includeRecentSessions
      const sessionLimit = options.limit ?? options.includeRecentSessions ?? 3;
      const recentSessions = sessions.slice(0, sessionLimit);

      if (recentSessions.length === 0) return null;

      const summaries: string[] = [];
      for (const { file } of recentSessions) {
        try {
          const raw = await fs.readFile(
            path.join(sessionsDir, file),
            "utf-8"
          );
          const archive = JSON.parse(raw);
          const date = new Date(archive.timestamp).toLocaleDateString();
          const firstUser = archive.messages
            ?.find((m: Message) => m.role === "user")
            ?.content?.slice(0, 100);
          const lastAsst = [...(archive.messages || [])]
            .reverse()
            .find((m: Message) => m.role === "assistant")
            ?.content?.slice(0, 100);

          summaries.push(
            `[${date}] ${archive.agentName}: ${firstUser ? `"${firstUser}"` : "N/A"} -> ${lastAsst ? `"${lastAsst}"` : "N/A"}`
          );
        } catch {}
      }

      return {
        source: "episodic",
        relevance: 6,
        content: `[RECENT SESSIONS]\n${summaries.join("\n")}`,
        timestamp: Date.now(),
      };
    } catch {
      return null;
    }
  }

  private async loadSemantic(
    options: LoadContextOptions
  ): Promise<MemorySource[]> {
    const sources: MemorySource[] = [];
    const knowledgeDir = path.join(this.sharedDir, "memory", "knowledge");

    try {
      const files = await fs.readdir(knowledgeDir);
      const chunks: {
        file: string;
        priority: number;
        tags: string[];
        summary: string;
        timestamp?: number;
      }[] = [];

      for (const file of files) {
        if (!file.endsWith(".json")) continue;
        try {
          const raw = await fs.readFile(
            path.join(knowledgeDir, file),
            "utf-8"
          );
          const chunk = JSON.parse(raw);
          chunks.push({
            file,
            priority: chunk.priority || 0,
            tags: chunk.tags || [],
            summary: chunk.summary || "",
            timestamp: chunk.timestamp,
          });
        } catch {}
      }

      // Apply confidence decay if timestamp available
      let scoredChunks = chunks.map((c) => ({
        ...c,
        score:
          c.priority +
          this.scoreKeywordMatch(
            c.tags.join(" ") + " " + c.summary,
            options.keywords
          ),
        effectiveScore: c.timestamp
          ? calculateEffectiveConfidence(
              { confidence: c.priority, timestamp: c.timestamp },
              Date.now()
            )
          : c.priority,
      }));

      scoredChunks.sort((a, b) => b.effectiveScore - a.effectiveScore);

      const chunkLimit = options.limit ?? 5;
      for (const chunk of scoredChunks.slice(0, chunkLimit)) {
        sources.push({
          source: "semantic",
          relevance: Math.min(10, chunk.score),
          content: chunk.summary,
          timestamp: chunk.timestamp,
          metadata: { tags: chunk.tags },
        });
      }
    } catch {}

    return sources;
  }

  private async loadStructured(
    options: LoadContextOptions
  ): Promise<MemorySource[]> {
    const sources: MemorySource[] = [];
    const memoryFile = path.join(this.dataDir, "memory.jsonl");

    // Check if v22b's memory file exists in shared location
    const v22bMemoryFile = path.join(
      this.sharedDir,
      "..",
      "v22b",
      "data",
      "memory.jsonl"
    );
    const filesToCheck = [memoryFile, v22bMemoryFile];

    for (const file of filesToCheck) {
      try {
        const raw = await fs.readFile(file, "utf-8");
        const lines = raw.split("\n").filter((l) => l.trim());
        const entries: any[] = [];

        for (const line of lines) {
          try {
            const entry = JSON.parse(line);
            if (entry.importance >= (options.minRelevance ?? 3)) {
              entries.push(entry);
            }
          } catch {}
        }

        const scored = entries.map((e) => ({
          ...e,
          relevanceScore:
            e.importance +
            this.scoreKeywordMatch(
              e.content + " " + e.tags.join(" "),
              options.keywords
            ),
        }));
        scored.sort((a, b) => b.relevanceScore - a.relevanceScore);

        const entryLimit = options.limit ?? 5;
        for (const entry of scored.slice(0, entryLimit)) {
          sources.push({
            source: "structured",
            relevance: Math.min(10, entry.relevanceScore),
            content: `[${entry.category}] ${entry.content}`,
            timestamp: entry.timestamp,
            metadata: { category: entry.category, tags: entry.tags },
          });
        }
      } catch {}
    }

    return sources;
  }

  private scoreKeywordMatch(text: string, keywords?: string[]): number {
    if (!keywords || keywords.length === 0) return 0;
    const textLower = (text || "").toLowerCase();
    let score = 0;
    for (const kw of keywords) {
      if (textLower.includes(kw.toLowerCase())) score += 3;
    }
    return score;
  }

  private rankSources(
    sources: MemorySource[],
    query?: string,
    keywords?: string[]
  ): MemorySource[] {
    const allKeywords = [...(keywords || [])];
    if (query) {
      allKeywords.push(
        ...query.toLowerCase().split(/\s+/).filter((w) => w.length > 3)
      );
    }

    return sources
      .map((s) => {
        let score = s.relevance;
        if (allKeywords.length > 0) {
          score += this.scoreKeywordMatch(s.content, allKeywords);
        }
        return { ...s, relevance: score };
      })
      .sort((a, b) => b.relevance - a.relevance);
  }

  private packIntoBudget(
    sources: MemorySource[],
    maxTokens?: number
  ): string {
    const budget =
      maxTokens ??
      this.defaultBudget.episodic +
        this.defaultBudget.semantic +
        this.defaultBudget.structured +
        this.defaultBudget.extracted;
    let used = 0;
    const lines: string[] = [];

    const bySource = new Map<string, MemorySource[]>();
    for (const s of sources) {
      const arr = bySource.get(s.source) || [];
      arr.push(s);
      bySource.set(s.source, arr);
    }

    const typePriority = ["extracted", "semantic", "structured", "episodic"];
    for (const sourceType of typePriority) {
      const typeSources = bySource.get(sourceType) || [];
      for (const s of typeSources) {
        const tokens = Math.ceil(s.content.length / 4) + 10;
        if (used + tokens > budget) break;
        lines.push(s.content);
        used += tokens;
      }
    }

    if (lines.length === 0)
      return "[KNOWLEDGE] No relevant prior context available.";

    return `[KNOWLEDGE SYSTEM] Prior context from ${sources.length} sources:\n\n${lines.join("\n---\n")}`;
  }

  async getStats(): Promise<Record<string, number>> {
    const stats: Record<string, number> = {};
    try {
      const sessions = await fs.readdir(path.join(this.sharedDir, "sessions"));
      stats.episodicSessions = sessions.filter((f) => f.endsWith(".json")).length;
    } catch {
      stats.episodicSessions = 0;
    }
    try {
      const chunks = await fs.readdir(
        path.join(this.sharedDir, "memory", "knowledge")
      );
      stats.semanticChunks = chunks.filter((f) => f.endsWith(".json")).length;
    } catch {
      stats.semanticChunks = 0;
    }
    try {
      const raw = await fs.readFile(
        path.join(this.dataDir, "memory.jsonl"),
        "utf-8"
      );
      stats.structuredEntries = raw.split("\n").filter((l) => l.trim()).length;
    } catch {
      stats.structuredEntries = 0;
    }
    return stats;
  }
}

export const knowledgeSystem = new KnowledgeSystem();
