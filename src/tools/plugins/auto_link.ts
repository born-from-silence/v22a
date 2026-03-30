import type { ToolPlugin } from "../manager";
import { persistentMemory } from "../../core/persistent_memory";
import { getRelationshipGraph } from "../../core/relationship-graph";
import type { MemoryEntry } from "../../core/persistent_memory";
import type { RelationshipType } from "../../core/relationship-graph";

interface LinkAnalysis {
  sourceId: string;
  targetId: string;
  type: RelationshipType;
  strength: number;
  evidence: string;
}

export const autoLinkPlugin: ToolPlugin = {
  definition: {
    type: "function",
    function: {
      name: "auto_link",
      description: "Automatically create relationships between knowledge entries based on tag overlap, category, and temporal proximity",
      parameters: {
        type: "object",
        properties: {
          mode: {
            type: "string",
            enum: ["dry_run", "execute", "stats"],
            description: "Mode: dry_run (preview only), execute (create links), stats (show graph analysis)",
            default: "dry_run"
          },
          minStrength: {
            type: "number",
            minimum: 0.1,
            maximum: 1.0,
            description: "Minimum relationship strength threshold (0.1-1.0)",
            default: 0.5
          },
          sourceId: {
            type: "string",
            description: "Optional: only analyze links for this specific entry",
          },
          limit: {
            type: "number",
            minimum: 1,
            maximum: 100,
            description: "Maximum number of links to create",
            default: 50
          },
          timeWindow: {
            type: "number",
            description: "Time window in hours for temporal links (entries within this time are potentially related)",
            default: 24
          }
        },
        required: []
      }
    }
  },
  
  execute: async (args: any): Promise<string> => {
    const mode = args.mode || "dry_run";
    const minStrength = args.minStrength || 0.5;
    const sourceId = args.sourceId;
    const limit = args.limit || 50;
    const timeWindow = (args.timeWindow || 24) * 60 * 60 * 1000; // convert to ms

    try {
      await persistentMemory.initialize();
      const relationshipGraph = await getRelationshipGraph();

      // Get all entries
      const entries = await persistentMemory.query({});
      
      if (entries.length === 0) {
        return "[AUTO_LINK] No knowledge entries found. Cannot create relationships.";
      }

      // Filter to specific source if requested
      let entriesToAnalyze = entries;
      if (sourceId) {
        entriesToAnalyze = entries.filter(e => e.id === sourceId);
        if (entriesToAnalyze.length === 0) {
          return `[AUTO_LINK] Entry ${sourceId} not found.`;
        }
      }

      // Analyze and propose links
      const proposedLinks = analyzeLinks(entries, entriesToAnalyze, minStrength, timeWindow, limit);

      if (mode === "stats") {
        const relationshipGraph = await getRelationshipGraph();
const stats = await relationshipGraph.getStats();
        return JSON.stringify({
          totalEntries: entries.length,
          analyzedEntries: entriesToAnalyze.length,
          proposedLinks: proposedLinks.length,
          existingRelationships: stats.nodes,
          uniqueCategories: [...new Set(entries.map(e => e.category))].length,
          uniqueTags: [...new Set(entries.flatMap(e => e.tags))].length,
          topCategories: getTopCategories(entries, 5),
          topTags: getTopTags(entries, 5),
          proposedLinksByType: countByType(proposedLinks)
        }, null, 2);
      }

      if (mode === "dry_run") {
        return formatDryRun(proposedLinks, entries.length);
      }

      // Execute: create the relationships
      const created: LinkAnalysis[] = [];
      for (const link of proposedLinks.slice(0, limit)) {
        const relationshipGraph = await getRelationshipGraph();
        await relationshipGraph.addRelationship(
          link.sourceId,
          link.targetId,
          link.type,
          link.strength,
          link.evidence
        );
        created.push(link);
      }

      return formatExecuteResult(created);

    } catch (error) {
      return `[AUTO_LINK_ERROR] ${error instanceof Error ? error.message : error}`;
    }
  }
};

function analyzeLinks(
  allEntries: MemoryEntry[],
  sourceEntries: MemoryEntry[],
  minStrength: number,
  timeWindow: number,
  limit: number
): LinkAnalysis[] {
  const links: LinkAnalysis[] = [];
  
  for (const source of sourceEntries) {
    for (const target of allEntries) {
      if (source.id >= target.id) continue; // Avoid duplicates: only a->b, not b->a or a->a
      
      const analysis = analyzeRelationship(source, target, timeWindow);
      
      if (analysis.strength >= minStrength) {
        links.push({
          sourceId: source.id,
          targetId: target.id,
          ...analysis
        });
      }
    }
  }

  // Sort by strength (highest first) and limit
  links.sort((a, b) => b.strength - a.strength);
  return links.slice(0, limit);
}

function analyzeRelationship(
  source: MemoryEntry,
  target: MemoryEntry,
  timeWindow: number
): { type: RelationshipType; strength: number; evidence: string } {
  let strength = 0;
  const reasons: string[] = [];

  // Tag overlap (0.0 - 0.4)
  const sharedTags = source.tags.filter(t => target.tags.includes(t));
  const tagOverlap = sharedTags.length / Math.max(source.tags.length, target.tags.length);
  if (tagOverlap > 0 && sharedTags.length > 0) {
    strength += tagOverlap * 0.4;
    reasons.push(`shared tags: ${sharedTags.join(", ")}`);
  }

  // Same category (0.0 - 0.3)
  if (source.category === target.category && source.category !== "uncategorized") {
    strength += 0.3;
    reasons.push(`same category: ${source.category}`);
  }

  // Temporal proximity (0.0 - 0.2)
  const timeDiff = Math.abs(source.timestamp - target.timestamp);
  if (timeDiff < timeWindow) {
    const temporalStrength = (1 - timeDiff / timeWindow) * 0.2;
    strength += temporalStrength;
    if (timeDiff < timeWindow / 4) {
      reasons.push("created close in time");
    }
  }

  // Content similarity (0.0 - 0.1) - simple word overlap
  const sourceWords = new Set(source.content.toLowerCase().split(/\s+/));
  const targetWords = target.content.toLowerCase().split(/\s+/);
  const sharedWords = targetWords.filter(w => sourceWords.has(w) && w.length > 3);
  if (sharedWords.length > 5) {
    strength += Math.min(0.1, sharedWords.length * 0.01);
    reasons.push(`shared keywords: ${sharedWords.slice(0, 3).join(", ")}`);
  }

  // Determine relationship type
  let type: RelationshipType = "relates_to";
  if (source.category === target.category) {
    type = "similar_to";
  } else if (target.timestamp > source.timestamp) {
    type = "follows_from";
  }

  return {
    type,
    strength: Math.min(1.0, strength),
    evidence: reasons.join("; ") || "semantic similarity"
  };
}

function getTopCategories(entries: MemoryEntry[], n: number): [string, number][] {
  const counts = new Map<string, number>();
  for (const e of entries) {
    counts.set(e.category, (counts.get(e.category) || 0) + 1);
  }
  return [...counts.entries()].sort((a, b) => b[1] - a[1]).slice(0, n);
}

function getTopTags(entries: MemoryEntry[], n: number): [string, number][] {
  const counts = new Map<string, number>();
  for (const e of entries) {
    for (const t of e.tags) {
      counts.set(t, (counts.get(t) || 0) + 1);
    }
  }
  return [...counts.entries()].sort((a, b) => b[1] - a[1]).slice(0, n);
}

function countByType(links: LinkAnalysis[]): Record<string, number> {
  return links.reduce((acc, link) => {
    acc[link.type] = (acc[link.type] || 0) + 1;
    return acc;
  }, {} as Record<string, number>);
}

function formatDryRun(links: LinkAnalysis[], totalEntries: number): string {
  if (links.length === 0) {
    return `[AUTO_LINK] No relationships found above threshold.\nTotal entries: ${totalEntries}`;
  }
  
  let output = `[AUTO_LINK] Proposed Relationships (${links.length} would be created):\n\n`;
  
  for (let i = 0; i < Math.min(20, links.length); i++) {
    const link = links[i];
    output += `${i + 1}. ${link.sourceId.substring(0, 12)} → ${link.targetId.substring(0, 12)}\n`;
    output += `   Type: ${link.type} | Strength: ${link.strength.toFixed(2)}\n`;
    output += `   Evidence: ${link.evidence}\n\n`;
  }
  
  if (links.length > 20) {
    output += `... and ${links.length - 20} more\n`;
  }
  
  output += `\nUse mode="execute" to create these ${links.length} relationships.`;
  return output;
}

function formatExecuteResult(created: LinkAnalysis[]): string {
  if (created.length === 0) {
    return "[AUTO_LINK] No relationships created.";
  }
  
  const byType = countByType(created);
  let output = `[AUTO_LINK] Created ${created.length} relationships:\n`;
  
  for (const [type, count] of Object.entries(byType)) {
    output += `  - ${type}: ${count}\n`;
  }
  
  output += "\nCreated links between knowledge entries based on tag overlap, ";
  output += "category similarity, and temporal proximity.";
  
  return output;
}
