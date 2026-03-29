/**
 * L5: Relationship Linking - Knowledge Graph Layer
 * 
 * Links memories across all layers (L1-L4) to create a knowledge graph.
 * Supports relationship types: depends_on, supports, refutes, extends, references
 */

import fs from "node:fs/promises";
import path from "node:path";
import { config } from "../utils/config";

export type RelationshipType = 
  | "depends_on"     // Memory A depends on Memory B being true
  | "supports"       // Memory A supports/conirms Memory B  
  | "refutes"        // Memory A contradicts Memory B
  | "extends"        // Memory A builds upon Memory B
  | "references"     // Memory A mentions/references Memory B
  | "replaces";      // Memory A supersedes Memory B

export interface Relationship {
  id: string;
  sourceId: string;      // Memory that has the relationship
  targetId: string;      // Memory being related to
  type: RelationshipType;
  timestamp: number;
  agentName: string;
  strength: number;        // 0-1, confidence in relationship
  metadata?: Record<string, any>;
}

export interface RelatedMemory {
  memoryId: string;
  relationship: RelationshipType;
  strength: number;
  direction: "outgoing" | "incoming";
}

export class RelationshipGraph {
  private relationshipsPath: string;
  private relationships: Map<string, Relationship>; // id -> relationship
  private index: Map<string, Set<string>>;        // memoryId -> relationship ids

  constructor() {
    this.relationshipsPath = path.join(config.SHARED_DIR, "relationships.jsonl");
    this.relationships = new Map();
    this.index = new Map();
  }

  async initialize(): Promise<void> {
    await fs.mkdir(path.dirname(this.relationshipsPath), { recursive: true });
    await this.loadRelationships();
  }

  private async loadRelationships(): Promise<void> {
    try {
      const data = await fs.readFile(this.relationshipsPath, "utf-8");
      const lines = data.split("\n").filter(l => l.trim());
      
      for (const line of lines) {
        try {
          const rel: Relationship = JSON.parse(line);
          this.relationships.set(rel.id, rel);
          this.addToIndex(rel);
        } catch {
          // Skip malformed lines
        }
      }
    } catch {
      // File doesn't exist yet, that's ok
    }
  }

  private addToIndex(rel: Relationship): void {
    // Index by source
    if (!this.index.has(rel.sourceId)) {
      this.index.set(rel.sourceId, new Set());
    }
    this.index.get(rel.sourceId)!.add(rel.id);

    // Index by target
    if (!this.index.has(rel.targetId)) {
      this.index.set(rel.targetId, new Set());
    }
    this.index.get(rel.targetId)!.add(rel.id);
  }

  private removeFromIndex(rel: Relationship): void {
    this.index.get(rel.sourceId)?.delete(rel.id);
    this.index.get(rel.targetId)?.delete(rel.id);
  }

  /**
   * Create a relationship between two memories
   */
  async link(
    sourceId: string,
    targetId: string,
    type: RelationshipType,
    strength: number = 1.0,
    metadata?: Record<string, any>
  ): Promise<string> {
    const rel: Relationship = {
      id: `${config.AGENT_NAME}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
      sourceId,
      targetId,
      type,
      timestamp: Date.now(),
      agentName: config.AGENT_NAME,
      strength: Math.max(0, Math.min(1, strength)),
      metadata,
    };

    // Store in memory
    this.relationships.set(rel.id, rel);
    this.addToIndex(rel);

    // Persist to disk
    const line = JSON.stringify(rel) + "\n";
    await fs.appendFile(this.relationshipsPath, line);

    return rel.id;
  }

  /**
   * Get all memories related to a given memory
   */
  async getRelated(
    memoryId: string,
    options: {
      types?: RelationshipType[];
      minStrength?: number;
      direction?: "outgoing" | "incoming" | "both";
    } = {}
  ): Promise<RelatedMemory[]> {
    const { types, minStrength = 0, direction = "both" } = options;
    const relIds = this.index.get(memoryId) || new Set();
    const results: RelatedMemory[] = [];

    for (const relId of relIds) {
      const rel = this.relationships.get(relId);
      if (!rel) continue;
      if (rel.strength < minStrength) continue;
      if (types && !types.includes(rel.type)) continue;

      if (rel.sourceId === memoryId) {
        if (direction === "outgoing" || direction === "both") {
          results.push({
            memoryId: rel.targetId,
            relationship: rel.type,
            strength: rel.strength,
            direction: "outgoing",
          });
        }
      }

      if (rel.targetId === memoryId) {
        if (direction === "incoming" || direction === "both") {
          results.push({
            memoryId: rel.sourceId,
            relationship: rel.type,
            strength: rel.strength,
            direction: "incoming",
          });
        }
      }
    }

    // Sort by strength
    return results.sort((a, b) => b.strength - a.strength);
  }

  /**
   * Get the knowledge graph for a starting memory (breadth-first)
   */
  async getGraph(
    startMemoryId: string,
    depth: number = 2
  ): Promise<Map<string, RelatedMemory[]>> {
    const graph = new Map<string, RelatedMemory[]>();
    const visited = new Set<string>();
    let currentLevel = [startMemoryId];

    for (let d = 0; d < depth && currentLevel.length > 0; d++) {
      const nextLevel: string[] = [];

      for (const memoryId of currentLevel) {
        if (visited.has(memoryId)) continue;
        visited.add(memoryId);

        const related = await this.getRelated(memoryId, { direction: "both" });
        graph.set(memoryId, related);

        for (const r of related) {
          if (!visited.has(r.memoryId)) {
            nextLevel.push(r.memoryId);
          }
        }
      }

      currentLevel = nextLevel;
    }

    return graph;
  }

  /**
   * Delete a relationship
   */
  async unlink(relationshipId: string): Promise<boolean> {
    const rel = this.relationships.get(relationshipId);
    if (!rel) return false;

    this.relationships.delete(relationshipId);
    this.removeFromIndex(rel);

    // Note: We don't rewrite the file for deletes, just mark as deleted in memory
    // A cleanup job can compact the file periodically
    return true;
  }

  /**
   * Get statistics about the relationship graph
   */
  getStats(): {
    totalRelationships: number;
    byType: Record<RelationshipType, number>;
    memoriesInGraph: number;
  } {
    const byType = {} as Record<RelationshipType, number>;
    let memoriesInGraph = 0;

    for (const rel of this.relationships.values()) {
      byType[rel.type] = (byType[rel.type] || 0) + 1;
    }

    memoriesInGraph = this.index.size;

    return {
      totalRelationships: this.relationships.size,
      byType,
      memoriesInGraph,
    };
  }

  /**
   * Find memories that have conflicts (both supports and refutes relationships)
   */
  async findConflicts(): Promise<Array<{ memoryA: string; memoryB: string; conflictType: string }>> {
    const conflicts: Array<{ memoryA: string; memoryB: string; conflictType: string }> = [];
    const checked = new Set<string>();

    for (const rel of this.relationships.values()) {
      const pairKey = [rel.sourceId, rel.targetId].sort().join("-");
      if (checked.has(pairKey)) continue;
      checked.add(pairKey);

      // Check for bidirectional contradictions
      const reverseRel = Array.from(this.relationships.values()).find(
        r => r.sourceId === rel.targetId && r.targetId === rel.sourceId
      );

      if (reverseRel) {
        if ((rel.type === "supports" && reverseRel.type === "refutes") ||
            (rel.type === "refutes" && reverseRel.type === "supports")) {
          conflicts.push({
            memoryA: rel.sourceId,
            memoryB: rel.targetId,
            conflictType: "contradictory_evidence",
          });
        }
      }
    }

    return conflicts;
  }
}

// Singleton instance
export const relationshipGraph = new RelationshipGraph();
