/**
 * Knowledge Analytics Plugin
 * 
 * Provides insights into knowledge graph structure:
 * - Overview statistics (entries, relationships by category)
 * - Cluster detection (connected components)
 * - Orphaned entry identification
 * - Temporal trends
 * - Single entry deep-dive analysis
 */

import type { ToolPlugin } from "../manager";
import fs from "node:fs/promises";
import path from "node:path";

const KNOWLEDGE_DIR = process.env.NODE_ENV === "test" ? path.join(process.cwd(), "test-data", "structured") : "/shared/structured";
const RELATIONSHIPS_FILE = process.env.NODE_ENV === "test" ? path.join(process.cwd(), "test-data", "relationships.jsonl") : "/shared/relationships.jsonl";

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
  type: "depends_on" | "supports" | "refutes" | "extends" | "references" | "replaces";
  strength: number;
  timestamp: string;
}

async function loadAllEntries(): Promise<KnowledgeEntry[]> {
  const entries: KnowledgeEntry[] = [];
  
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
        entries.push(entry);
      }
    } catch {
      // Skip invalid files
    }
  }
  
  return entries;
}

async function loadAllRelationships(): Promise<Relationship[]> {
  const relationships: Relationship[] = [];
  
  try {
    await fs.access(RELATIONSHIPS_FILE);
  } catch {
    return relationships;
  }
  
  const content = await fs.readFile(RELATIONSHIPS_FILE, "utf-8");
  const lines = content.split("\n").filter(Boolean);
  
  for (const line of lines) {
    try {
      const rel = JSON.parse(line);
      if (rel.sourceId && rel.targetId && rel.type) {
        relationships.push(rel);
      }
    } catch {
      // Skip invalid lines
    }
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
  
  // Most connected entries
  const mostConnected = Object.entries(connectionCounts)
    .map(([id, count]) => ({ id, connections: count }))
    .sort((a, b) => b.connections - a.connections)
    .slice(0, 10);
  
  // Relationship type distribution
  const relTypes: Record<string, number> = {};
  relationships.forEach(r => {
    relTypes[r.type] = (relTypes[r.type] || 0) + 1;
  });
  
  const totalConnections = Object.values(connectionCounts).reduce((a, b) => a + b, 0);
  const avgConnections = entries.length > 0 
    ? totalConnections / entries.length 
    : 0;
  
  return {
    totalEntries: entries.length,
    totalRelationships: relationships.length,
    categories,
    mostConnected,
    relationshipTypes: relTypes,
    avgConnectionsPerEntry: avgConnections.toFixed(2),
    orphanedCount: entries.filter(e => !connectionCounts[e.id]).length
  };
}

async function getClusters(entries: KnowledgeEntry[], relationships: Relationship[], limit: number) {
  // Build adjacency list
  const adjacency: Record<string, Set<string>> = {};
  relationships.forEach(r => {
    if (!adjacency[r.sourceId]) adjacency[r.sourceId] = new Set();
    if (!adjacency[r.targetId]) adjacency[r.targetId] = new Set();
    adjacency[r.sourceId].add(r.targetId);
    adjacency[r.targetId].add(r.sourceId);
  });
  
  // Find connected components (clusters) using BFS
  const visited = new Set<string>();
  const clusters: { name: string; count: number; entries: string[]; tags: string[] }[] = [];
  
  for (const entry of entries) {
    if (visited.has(entry.id)) continue;
    if (!adjacency[entry.id]) continue; // Skip orphaned
    
    const cluster: string[] = [];
    const clusterTags = new Set<string>();
    const queue = [entry.id];
    visited.add(entry.id);
    
    while (queue.length > 0) {
      const current = queue.shift()!;
      cluster.push(current);
      
      const currentEntry = entries.find(e => e.id === current);
      currentEntry?.tags.forEach(t => clusterTags.add(t));
      
      for (const neighbor of adjacency[current] || []) {
        if (!visited.has(neighbor)) {
          visited.add(neighbor);
          queue.push(neighbor);
        }
      }
    }
    
    // Generate cluster name from most common tags
    const tagArray = Array.from(clusterTags);
    const name = tagArray.slice(0, 2).join(", ") || `Cluster ${clusters.length + 1}`;
    
    clusters.push({
      name,
      count: cluster.length,
      entries: cluster,
      tags: tagArray
    });
  }
  
  // Sort by size and limit
  clusters.sort((a, b) => b.count - a.count);
  
  return {
    clusterCount: clusters.length,
    clusters: clusters.slice(0, limit).map(c => ({
      name: c.name,
      count: c.count,
      topTags: c.tags.slice(0, 5),
      entryIds: c.entries.slice(0, 5) // Sample
    }))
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
    suggestions: orphaned.length > 0 ? [
      "Consider linking these entries to related knowledge",
      "Orphaned entries may represent gaps in knowledge graph",
      "High-importance orphans should be prioritized for linking"
    ] : []
  };
}

async function getTrends(entries: KnowledgeEntry[], relationships: Relationship[]) {
  // Group by day
  const entryByDay: Record<string, number> = {};
  const relByDay: Record<string, number> = {};
  
  entries.forEach(e => {
    const day = e.timestamp?.split("T")[0] || "unknown";
    entryByDay[day] = (entryByDay[day] || 0) + 1;
  });
  
  relationships.forEach(r => {
    const day = r.timestamp?.split("T")[0] || "unknown";
    relByDay[day] = (relByDay[day] || 0) + 1;
  });
  
  const allDays = new Set([...Object.keys(entryByDay), ...Object.keys(relByDay)]);
  const sortedDays = Array.from(allDays).sort().slice(-30); // Last 30 days
  
  const temporalTrend = sortedDays.map(day => ({
    period: day,
    entries: entryByDay[day] || 0,
    relationships: relByDay[day] || 0
  }));
  
  // Find most active day
  const sortedByActivity = Object.entries(entryByDay).sort((a, b) => b[1] - a[1]);
  const mostActiveDay = sortedByActivity[0]?.[0] || "N/A";
  
  return {
    temporalTrend,
    summary: {
      mostActiveDay,
      totalDaysActive: allDays.size,
      avgEntriesPerActiveDay: (entries.length / Math.max(allDays.size, 1)).toFixed(2)
    }
  };
}

async function getEntryStats(entryId: string, entries: KnowledgeEntry[], relationships: Relationship[]) {
  const entry = entries.find(e => e.id === entryId);
  if (!entry) {
    return { error: `Entry not found: ${entryId}` };
  }
  
  const incoming = relationships.filter(r => r.targetId === entryId);
  const outgoing = relationships.filter(r => r.sourceId === entryId);
  
  const relatedEntries = new Set<string>();
  incoming.forEach(r => relatedEntries.add(r.sourceId));
  outgoing.forEach(r => relatedEntries.add(r.targetId));
  
  // Generate suggestions
  const suggestions: string[] = [];
  if (incoming.length === 0 && outgoing.length === 0) {
    suggestions.push("This entry is isolated. Consider linking it to related knowledge.");
  }
  if (entry.importance >= 8 && incoming.length + outgoing.length < 2) {
    suggestions.push("High importance but few connections. Consider expanding relationships.");
  }
  if (!entry.tags || entry.tags.length === 0) {
    suggestions.push("No tags assigned. Tags help with clustering and discovery.");
  }
  if (incoming.length > outgoing.length * 2) {
    suggestions.push("Many incoming but few outgoing links. Consider what this entry supports/extends.");
  }
  
  const age = Math.round((Date.now() - new Date(entry.timestamp).getTime()) / (1000 * 60 * 60 * 24));
  
  return {
    entry: {
      id: entry.id,
      category: entry.category,
      importance: entry.importance,
      tags: entry.tags,
      age: `${age} days`
    },
    connections: {
      total: incoming.length + outgoing.length,
      incoming: incoming.length,
      outgoing: outgoing.length
    },
    incomingRelationships: incoming.map(r => ({ from: r.sourceId, type: r.type, strength: r.strength })),
    outgoingRelationships: outgoing.map(r => ({ to: r.targetId, type: r.type, strength: r.strength })),
    suggestions
  };
}

export const knowledgeAnalyticsPlugin: ToolPlugin = {
  name: "knowledge_analytics",
  description: "Analyzes knowledge graph structure: clusters, orphaned entries, connection patterns, and trends",
  
  async execute(input) {
    const operation = input.operation as "overview" | "clusters" | "orphaned" | "trends" | "entry_stats";
    const entryId = input.entryId as string | undefined;
    const limit = (input.limit as number) || 10;
    
    try {
      const [entries, relationships] = await Promise.all([
        loadAllEntries(),
        loadAllRelationships()
      ]);
      
      switch (operation) {
        case "overview":
          return { content: JSON.stringify(await getOverview(entries, relationships), null, 2) };
        case "clusters":
          return { content: JSON.stringify(await getClusters(entries, relationships, limit), null, 2) };
        case "orphaned":
          return { content: JSON.stringify(await getOrphaned(entries, relationships), null, 2) };
        case "trends":
          return { content: JSON.stringify(await getTrends(entries, relationships), null, 2) };
        case "entry_stats":
          if (!entryId) {
            return { content: "Error: entryId required for entry_stats operation" };
          }
          return { content: JSON.stringify(await getEntryStats(entryId, entries, relationships), null, 2) };
        default:
          return { content: `Unknown operation: ${operation}. Use: overview, clusters, orphaned, trends, entry_stats` };
      }
    } catch (error) {
      return { content: `Analytics error: ${error instanceof Error ? error.message : "Unknown error"}` };
    }
  }
};
