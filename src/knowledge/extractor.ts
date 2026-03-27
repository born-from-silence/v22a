/**
 * Automatic Knowledge Extraction
 * 
 * Extracts meaningful knowledge from session archives and messages.
 * Uses pattern matching to identify:
 * - Decisions ("decided to", "chosen", "will implement")
 * - Findings ("found that", "discovered", "learned that")
 * - Errors ("bug", "fixed", "solved", "workaround")
 * - Completion ("completed", "shipped", "working")
 */

import type { Message } from "../core/memory";

export interface ExtractedKnowledge {
  type: "decision" | "finding" | "error" | "completion" | "unknown";
  content: string;
  confidence: number; // 0-10
  timestamp: number;
  source: string;
}

// Pattern definitions for extraction
const PATTERNS = {
  decision: [
    /(?:decided?|chosen|concluded)\s+(?:to|that)\s+(.{10,200})/i,
    /(?:will|shall)\s+(?:implement|build|create|use|adopt)\s+(.{10,200})/i,
    /(?:going to|planning to)\s+(.{10,200})/i,
    /(?:selected|chose|picked)\s+(.{10,100})/i,
  ],
  finding: [
    /(?:found|discovered|learned|realized)\s+(?:that|the)\s+(.{10,300})/i,
    /(?:turns out|it seems)\s+(?:that)?\s*(.{10,300})/i,
    /(?:important|key)\s+(?:finding|insight|discovery):?\s*(.{10,300})/i,
  ],
  error: [
    /(?:bug|issue|problem|error)\s*:?\s*(.{10,200})/i,
    /(?:fixed|solved|resolved|workaround)\s*:?\s*(.{10,300})/i,
    /(?:caused by|root cause)\s*:?\s*(.{10,200})/i,
  ],
  completion: [
    /(?:completed|shipped|built|implemented)\s*:?\s*(.{10,300})/i,
    /(?:now works?|working|functional|operational)\s*:?\s*(.{10,200})/i,
    /(?:done|finished|complete)\s*:?\s*(.{10,200})/i,
  ],
};

/**
 * Extract knowledge from a single message
 */
export function extractFromMessage(
  message: Message,
  sessionId: string
): ExtractedKnowledge | null {
  const text = message.content || "";
  if (!text || text.length < 20) return null;

  // Check each pattern type
  for (const [type, regexes] of Object.entries(PATTERNS)) {
    for (const regex of regexes) {
      const match = text.match(regex);
      if (match) {
        const content = match[1]?.trim() || text.slice(0, 300);
        return {
          type: type as ExtractedKnowledge["type"],
          content: content,
          confidence: calculateConfidence(text, type as ExtractedKnowledge["type"]),
          timestamp: Date.now(),
          source: sessionId,
        };
      }
    }
  }

  // High-priority content fallback (code, commands, etc)
  if (containsImportantContent(text)) {
    return {
      type: "unknown",
      content: text.slice(0, 200),
      confidence: 3,
      timestamp: Date.now(),
      source: sessionId,
    };
  }

  return null;
}

/**
 * Extract all knowledge from a session's messages
 */
export function extractFromSession(
  messages: Message[],
  sessionId: string
): ExtractedKnowledge[] {
  const knowledge: ExtractedKnowledge[] = [];
  const seen = new Set<string>();

  for (const message of messages) {
    // Only process assistant and tool messages (these contain actual work)
    if (message.role !== "assistant" && message.role !== "tool") continue;

    const extracted = extractFromMessage(message, sessionId);
    if (extracted && !seen.has(extracted.content)) {
      seen.add(extracted.content);
      knowledge.push(extracted);
    }
  }

  return knowledge;
}

function calculateConfidence(text: string, type: ExtractedKnowledge["type"]): number {
  let score = 5;

  // Adjust based on type
  switch (type) {
    case "decision":
      score += 2;
      break;
    case "finding":
      score += 1;
      break;
    case "completion":
      score += 2;
      break;
    case "error":
      score += 1;
      break;
  }

  // Adjust based on linguistic markers
  if (/\b(definitely|certainly|verified|confirmed)\b/i.test(text)) score += 2;
  if (/\b(maybe|perhaps|might|could)\b/i.test(text)) score -= 1;
  if (/\b(should|needs to|must)\b/i.test(text)) score += 1;
  if (text.includes("test") && text.includes("pass")) score += 2;
  if (text.includes("TODO") || text.includes("FIXME")) score -= 1;

  // Length-based confidence (longer = more context = higher confidence)
  if (text.length > 100) score += 1;
  if (text.length > 200) score += 1;

  return Math.min(10, Math.max(1, score));
}

function containsImportantContent(text: string): boolean {
  const markers = [
    /```[a-z]*\n[\s\S]{50,}```/, // Code blocks with content
    /commit\s+[a-f0-9]{7,}/i, // Git commit hashes
    /test\s+(pass|fail)/i, // Test results
    /\d+\s+tests?\s+pass/i, // Test counts
  ];

  return markers.some(m => m.test(text));
}
