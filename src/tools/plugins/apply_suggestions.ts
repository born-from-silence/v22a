/**
 * Apply Link Suggestions Tool
 * 
 * Automatically creates knowledge graph relationships based on suggestions from link_suggestions.
 * Supports batch modes: auto-apply above threshold, interactive review, selective apply.
 */
import type { ToolPlugin, ToolRegistry } from "../manager";
import { PersistentMemory } from "../../core/persistent_memory";

const persistentMemory = new PersistentMemory();

interface Suggestion {
  sourceId: string;
  targetId: string;
  suggestedRelation: string;
  score: number;
  reason: string;
}

function calculateTagOverlap(tags1: string[], tags2: string[]): number {
  if (!tags1?.length || !tags2?.length) return 0;
  const set1 = new Set(tags1.map(t => t.toLowerCase()));
  const set2 = new Set(tags2.map(t => t.toLowerCase()));
  const intersection = [...set1].filter(x => set2.has(x));
  const union = new Set([...set1, ...set2]);
  return union.size > 0 ? intersection.length / union.size : 0;
}

function inferRelation(
  tags1: string[],
  tags2: string[],
  type1: string,
  type2: string
): { relation: "depends_on" | "causes" | "fixes" | "relates_to" | "implements"; reason: string } {
  const t1 = new Set(tags1?.map(t => t.toLowerCase()) || []);
  const t2 = new Set(tags2?.map(t => t.toLowerCase()) || []);
  
  if (t1.has("fix") || t2.has("fix")) {
    if (t1.has("bug") || t2.has("bug")) {
      return { relation: "fixes", reason: "fix/bug pairing" };
    }
  }
  
  if (type1 === "decision" && type2 === "finding") {
    return { relation: "follows_from" as any, reason: "decision follows from finding" };
  }
  
  if (type1 === "finding" && type2 === "decision") {
    return { relation: "causes", reason: "finding influences decision" };
  }
  
  if (t1.has("implementation") || t2.has("implementation")) {
    return { relation: "implements", reason: "implements related concept" };
  }
  
  return { relation: "relates_to", reason: "category/tag association" };
}

export const applySuggestionsPlugin: ToolPlugin = {
  definition: {
    type: "function",
    function: {
      name: "apply_suggestions",
      description: "Apply link suggestions to create knowledge graph relationships. Modes: 'auto' creates links above threshold; 'review' shows pending suggestions; 'apply' creates links for source_id; 'dry_run' previews without creating.",
      parameters: {
        type: "object",
        properties: {
          mode: {
            type: "string",
            enum: ["auto", "review", "apply", "dry_run"],
            description: "Mode: 'auto' - create links above threshold; 'review' - show suggestions; 'apply' - apply for source_id; 'dry_run' - preview only",
            default: "review",
          },
          source_id: {
            type: "string",
            description: "Optional: source entry ID to apply suggestions for. If not provided, operates on all entries.",
          },
          threshold: {
            type: "number",
            description: "Minimum score (0-1) for auto-creating links",
            default: 0.5,
          },
          max_links: {
            type: "number",
            description: "Maximum number of links to create",
            default: 50,
          },
        },
      },
    },
  },
  
  execute: async (args: any, registry?: ToolRegistry) => {
    try {
      await persistentMemory.initialize();
      
      const mode = args.mode || "review";
      const threshold = args.threshold || 0.5;
      const maxLinks = args.max_links || 50;
      const sourceId = args.source_id;
      
      // Get all entries
      const entries = await persistentMemory.query({});
      if (entries.length < 2) {
        return "[WARN] Need at least 2 knowledge entries to create links.";
      }
      
      const results = {
        mode,
        processed: 0,
        created: 0,
        skipped: 0,
        errors: [] as string[],
        links: [] as any[],
      };
      
      // Collect suggestions
      const suggestions: Suggestion[] = [];
      const targetEntries = sourceId 
        ? entries.filter(e => e.id === sourceId) 
        : entries.slice(0, 100); // Limit for performance
      
      for (const source of targetEntries) {
        if (!source.id) continue;
        
        // Query for related entries
        const related = entries.filter(e => e.id !== source.id && e.id);
        
        for (const target of related.slice(0, 20)) {
          if (!target.id) continue;
          
          const tagScore = calculateTagOverlap(source.tags || [], target.tags || []);
          if (tagScore >= 0.3) {
            const { relation, reason } = inferRelation(
              source.tags || [],
              target.tags || [],
              source.category,
              target.category
            );
            
            suggestions.push({
              sourceId: source.id,
              targetId: target.id,
              suggestedRelation: relation,
              score: tagScore,
              reason: `${reason} (tag overlap: ${(tagScore * 100).toFixed(0)}%)`,
            });
          }
        }
      }
      
      // Sort by score descending
      suggestions.sort((a, b) => b.score - a.score);
      
      // Apply based on mode
      if (mode === "dry_run") {
        const topSuggestions = suggestions.slice(0, 20);
        return JSON.stringify({
          mode: "dry_run",
          wouldCreate: topSuggestions.length,
          totalFound: suggestions.length,
          threshold,
          topSuggestions: topSuggestions.map(s => ({
            ...s,
            score: s.score.toFixed(3),
          })),
          instruction: "Use mode='auto' with same threshold to create links",
        }, null, 2);
      }
      
      if (mode === "review") {
        const topSuggestions = suggestions.slice(0, maxLinks);
        if (topSuggestions.length === 0) {
          return "No link suggestions found. Try lowering the threshold or using source_id.";
        }
        
        return JSON.stringify({
          mode: "review",
          suggestions: topSuggestions.map(s => ({
            ...s,
            score: s.score.toFixed(3),
          })),
          summary: {
            total: topSuggestions.length,
            avgScore: (topSuggestions.reduce((a, b) => a + b.score, 0) / topSuggestions.length).toFixed(3),
            highConfidence: topSuggestions.filter(s => s.score >= threshold).length,
          },
          instructions: [
            "Use mode='apply' with source_id to create these links",
            "Or use mode='auto' with threshold to auto-create high-confidence links",
            "Then run knowledge_link with action='get_related' to see connections",
          ],
        }, null, 2);
      }
      
      if (mode === "apply" || mode === "auto") {
        // Create links using knowledge_link tool if available
        const linksToCreate = mode === "auto" 
          ? suggestions.filter(s => s.score >= threshold) 
          : suggestions.slice(0, maxLinks);
        
        const actualLinks: any[] = [];
        
        // Try to use knowledge_link tool if registry is available
        let knowledgeLinkTool: any;
        if (registry) {
          try {
            knowledgeLinkTool = await registry.getTool("knowledge_link");
          } catch {
            // knowledge_link not available
          }
        }
        
        for (const sug of linksToCreate) {
          try {
            // Check if entries exist
            const source = await persistentMemory.getEntry(sug.sourceId);
            const target = await persistentMemory.getEntry(sug.targetId);
            
            if (!source || !target) {
              results.skipped++;
              continue;
            }
            
            const linkData = {
              sourceId: sug.sourceId,
              targetId: sug.targetId,
              relation: sug.suggestedRelation,
              strength: Math.round(sug.score * 10),
              reason: sug.reason,
              timestamp: Date.now(),
            };
            
            // Add link metadata to the source entry via tag
            const existingTags = source.tags || [];
            const linkTags = existingTags.filter((t: string) => !t.startsWith("link:"));
            const linkTag = `link:${sug.targetId}:${sug.suggestedRelation}`;
            
            await persistentMemory.updateEntry(sug.sourceId, {
              tags: [...linkTags, linkTag],
            });
            
            // If knowledge_link tool available, also create formal relationship
            if (knowledgeLinkTool) {
              try {
                await knowledgeLinkTool.execute({
                  action: "link",
                  sourceId: sug.sourceId,
                  targetId: sug.targetId,
                  relation: sug.suggestedRelation,
                  strength: Math.round(sug.score * 10),
                  description: sug.reason,
                });
              } catch {
                // Silent fail - we already updated tags
              }
            }
            
            actualLinks.push(linkData);
            results.created++;
          } catch (e: any) {
            results.errors.push(`Failed to link ${sug.sourceId} -> ${sug.targetId}: ${e.message}`);
          }
        }
        
        results.links = actualLinks;
        
        return JSON.stringify({
          mode,
          threshold,
          created: results.created,
          skipped: results.skipped,
          errors: results.errors.length,
          sampleLinks: actualLinks.slice(0, 5),
          instruction: "Run knowledge_link action='get_related' sourceId=<id> to view relationships",
        }, null, 2);
      }
      
      return "Unknown mode. Use 'auto', 'review', 'apply', or 'dry_run'.";
      
    } catch (e: any) {
      return `[ERROR] Failed to apply suggestions: ${e.message}`;
    }
  },
};
