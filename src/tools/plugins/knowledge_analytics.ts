/** * Knowledge Analytics Plugin - Reads from local memory.jsonl
 * 
 * Provides insights into knowledge graph structure:
 * - Overview statistics (entries, relationships by category)
 * - Cluster detection (connected components)
 * - Orphaned entry identification
 * - Temporal trends
 */
import type { ToolPlugin } from "../manager";
import fs from "node:fs/promises";
import path from "node:path";
import { config } from "../../utils/config";

interface KnowledgeEntry {
  id: string;
  timestamp: string;
  category: string;
  content: string;
  tags: string[];
  importance: number;
}

interface Relationship {
  sourceId: string;
  targetId: string;
  type: string;
  strength: number;
  timestamp: string;
}

// Source: test uses structured dir, production uses memory.jsonl
const KNOWLEDGE_DIR = process.env.NODE_ENV === "test" 
  ? path.join(process.cwd(), "test-data", "structured")
  : path.join(config.SHARED_DIR, "structured");
const RELATIONSHIPS_FILE = process.env.NODE_ENV === "test" 
  ? path.join(process.cwd(), "test-data", "relationships.jsonl")
  : path.join(config.SHARED_DIR, "relationships.jsonl");

async function loadAllEntries(): Promise<KnowledgeEntry[]> {
  const entries: KnowledgeEntry[] = [];
  
  // In test mode, read from structured directory
  if (process.env.NODE_ENV === "test") {
    try {
      await fs.access(KNOWLEDGE_DIR);
    } catch {
      return entries;
    }
    const files = (await fs.readdir(KNOWLEDGE_DIR, { withFileTypes: true }))
      .filter(f => f.isFile() && f.name.endsWith(".json"));
    
    for (const file of files) {
      try {
        const content = await fs.readFile(path.join(KNOWLEDGE_DIR, file.name), "utf-8");
        const entry = JSON.parse(content);
        if (entry.id && entry.content) {
          entries.push({
            id: entry.id,
            timestamp: typeof entry.timestamp === 'string' ? entry.timestamp : String(entry.timestamp),
            category: entry.category || "unknown",
            content: entry.content,
            tags: entry.tags || [],
            importance: entry.importance || 5,
          });
        }
      } catch {}
    }
    return entries;
  }
  
  // In production, read from local memory.jsonl and shared structured
  // First: local memory.jsonl
  try {
    const memoryFile = path.join(config.ROOT_DIR, "data", "memory.jsonl");
    await fs.access(memoryFile);
    const content = await fs.readFile(memoryFile, "utf-8");
    const lines = content.split("\n").filter(Boolean);
    
    for (const line of lines) {
      try {
        const entry = JSON.parse(line);
        if (entry.id && entry.content) {
          entries.push({
            id: entry.id,
            timestamp: String(entry.timestamp || Date.now()),
            category: entry.category || "unknown",
            content: entry.content,
            tags: entry.tags || [],
            importance: entry.importance || 5,
          });
        }
      } catch {}
    }
  } catch {}
  
  // Second: shared structured directory
  try {
    await fs.access(KNOWLEDGE_DIR);
    const files = (await fs.readdir(KNOWLEDGE_DIR, { withFileTypes: true }))
      .filter(f => f.isFile() && f.name.endsWith(".json"));
    
    for (const file of files) {
      try {
        const content = await fs.readFile(path.join(KNOWLEDGE_DIR, file.name), "utf-8");
        const entry = JSON.parse(content);
        if (entry.id && entry.content && !entries.some(e => e.id === entry.id)) {
          entries.push({
            id: entry.id,
            timestamp: String(entry.timestamp || Date.now()),
            category: entry.category || "unknown",
            content: entry.content,
            tags: entry.tags || [],
            importance: entry.importance || 5,
          });
        }
      } catch {}
    }
  } catch {}
  
  return entries;
}

async function loadAllRelationships(): Promise<Relationship[]> {
  const relationships: Relationship[] = [];
  
  // Read from relationships.jsonl
  try {
    await fs.access(RELATIONSHIPS_FILE);
    const content = await fs.readFile(RELATIONSHIPS_FILE, "utf-8");
    const lines = content.split("\n").filter(Boolean);
    
    for (const line of lines) {
      try {
        const rel = JSON.parse(line);
        if (rel.sourceId && rel.targetId && rel.type) {
          relationships.push({
            sourceId: rel.sourceId,
            targetId: rel.targetId,
            type: rel.type,
            strength: rel.strength || 1,
            timestamp: String(rel.timestamp || Date.now()),
          });
        }
      } catch {}
    }
  } catch {}
  
  // Also read from local knowledge_links.json if exists
  if (process.env.NODE_ENV !== "test") {
    try {
      const linksFile = path.join(config.ROOT_DIR, "data", "knowledge_links.json");
      await fs.access(linksFile);
      const data = await fs.readFile(linksFile, "utf-8");
      const links = JSON.parse(data);
      if (Array.isArray(links)) {
        for (const link of links) {
          if (link.sourceId && link.targetId && link.relation) {
            relationships.push({
              sourceId: link.sourceId,
              targetId: link.targetId,
              type: link.relation,
              strength: link.strength || 1,
              timestamp: String(link.timestamp || Date.now()),
            });
          }
        }
      }
    } catch {}
  }

  return relationships;
}

async function getOverview(entries: KnowledgeEntry[], relationships: Relationship[]) {
  // Category distribution
  const categories: Record<string, number> = {};
  entries.forEach(e => {
    categories[e.category] = (categories[e.category] || 0) + 1;
  });

  // Connection counts per entry
  const connectionCounts: Record<string, number> = {};
  relationships.forEach(r => {
    connectionCounts[r.sourceId] = (connectionCounts[r.sourceId] || 0) + 1;
    connectionCounts[r.targetId] = (connectionCounts[r.targetId] || 0) + 1;
  });

  const orphaned = entries.filter(e => !connectionCounts[e.id]);
  const isolated = entries.filter(e => (connectionCounts[e.id] || 0) === 1);
  const wellConnected = entries.filter(e => (connectionCounts[e.id] || 0) >= 3);

  return {
    totalEntries: entries.length,
    totalRelationships: relationships.length,
    categories,
    orphanedCount: orphaned.length,
    isolatedCount: isolated.length,
    wellConnectedCount: wellConnected.length,
    avgConnections: entries.length > 0 
      ? Object.values(connectionCounts).reduce((a, b) => a + b, 0) / entries.length 
      : 0,
  };
}

async function getOrphaned(entries: KnowledgeEntry[], relationships: Relationship[]) {
  const connectedIds = new Set<string>();
  relationships.forEach(r => {
    connectedIds.add(r.sourceId);
    connectedIds.add(r.targetId);
  });

  const orphaned = entries.filter(e => !connectedIds.has(e.id));

  return {
    orphanedCount: orphaned.length,
    totalEntries: entries.length,
    orphansByCategory: orphaned.reduce((acc, e) => {
      acc[e.category] = (acc[e.category] || 0) + 1;
      return acc;
    }, {} as Record<string, number>),
    orphaned: orphaned.map(e => e.id),
  };
}

export const knowledgeAnalyticsPlugin: ToolPlugin = {
  definition: {
    type: "function",
    function: {
      name: "knowledge_analytics",
      description: "Analyze knowledge graph structure: overview, orphaned entries, etc.",
      parameters: {
        type: "object",
        properties: {
          operation: {
            type: "string",
            enum: ["overview", "orphaned"],
            description: "Type of analysis to perform",
          },
        },
        required: ["operation"],
      },
    },
  },
  execute: async (input: { operation: string }): Promise<string> => {
    try {
      const [entries, relationships] = await Promise.all([
        loadAllEntries(),
        loadAllRelationships(),
      ]);

      switch (input.operation) {
        case "overview":
          return JSON.stringify(await getOverview(entries, relationships), null, 2);
        case "orphaned":
          return JSON.stringify(await getOrphaned(entries, relationships), null, 2);
        default:
          return `Unknown operation: ${input.operation}. Use: overview, orphaned`;
      }
    } catch (error) {
      return `Analytics error: ${error instanceof Error ? error.message : "Unknown error"}`;
    }
  },
};
