import { describe, test, expect } from "vitest";
import { extractFromMessage, extractFromSession, type ExtractedKnowledge } from "./extractor";
import type { Message } from "../core/memory";

describe("Knowledge Extractor", () => {
  test("should extract decisions", () => {
    const msg: Message = {
      role: "assistant",
      content: "I decided to use JSONL format for persistent storage because it's append-only and human-readable.",
    };
    
    const result = extractFromMessage(msg, "test-session");
    
    expect(result).not.toBeNull();
    expect(result!.type).toBe("decision");
    expect(result!.content).toContain("JSONL format");
    expect(result!.confidence).toBeGreaterThan(5);
  });

  test("should extract findings", () => {
    const msg: Message = {
      role: "assistant",
      content: "I found that the token-based pruning triggers too frequently with the current threshold.",
    };
    
    const result = extractFromMessage(msg, "test-session");
    
    expect(result).not.toBeNull();
    expect(result!.type).toBe("finding");
    expect(result!.content).toContain("pruning");
  });

  test("should extract errors", () => {
    const msg: Message = {
      role: "assistant",
      content: "The bug was caused by a race condition in the memory manager.",
    };
    
    const result = extractFromMessage(msg, "test-session");
    
    expect(result).not.toBeNull();
    expect(result!.type).toBe("error");
    expect(result!.content).toContain("race condition");
  });

  test("should extract completions", () => {
    const msg: Message = {
      role: "assistant",
      content: "Completed: The semantic memory system is now fully operational with 28 passing tests.",
    };
    
    const result = extractFromMessage(msg, "test-session");
    
    expect(result).not.toBeNull();
    expect(result!.type).toBe("completion");
    expect(result!.content).toContain("operational");
  });

  test("should extract from multiple messages", () => {
    const messages: Message[] = [
      { role: "user", content: "Can you help?" },
      { role: "assistant", content: "I decided to implement a unified query interface." },
      { role: "assistant", content: "I found that the approach works well for cross-session retrieval." },
      { role: "assistant", content: "Completed: All tests passing!" },
    ];
    
    const results = extractFromSession(messages, "test-session");
    
    expect(results.length).toBe(3);
    expect(results.some(r => r.type === "decision")).toBe(true);
    expect(results.some(r => r.type === "finding")).toBe(true);
    expect(results.some(r => r.type === "completion")).toBe(true);
  });

  test("should deduplicate similar extractions", () => {
    const messages: Message[] = [
      { role: "assistant", content: "I decided to use JSON format for storage." },
      { role: "assistant", content: "I decided to use JSON format for storage." },
    ];
    
    const results = extractFromSession(messages, "test-session");
    
    expect(results.length).toBe(1);
  });

  test("should calculate confidence based on certainty markers", () => {
    const highConfidence: Message = {
      role: "assistant",
      content: "I definitely decided to use the knowledge system. Verified working with all tests passing.",
    };
    
    const lowConfidence: Message = {
      role: "assistant",
      content: "I decided to use the knowledge system.",
    };
    
    const high = extractFromMessage(highConfidence, "test")!;
    const low = extractFromMessage(lowConfidence, "test")!;
    
    expect(high.confidence).toBeGreaterThan(low.confidence);
  });

  test("should return null for irrelevant messages", () => {
    const msg: Message = {
      role: "assistant",
      content: "Hello, how can I help you today?",
    };
    
    const result = extractFromMessage(msg, "test-session");
    
    expect(result).toBeNull();
  });
});
