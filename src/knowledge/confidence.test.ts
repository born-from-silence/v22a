import { describe, test, expect } from "vitest";
import {
  calculateEffectiveConfidence,
  shouldPrune,
  getDecayInfo,
  type ConfidenceScored,
} from "./confidence";

describe("Confidence Decay", () => {
  const makeItem = (
    confidence: number,
    type: string,
    ageDays: number,
    accessCount: number = 0
  ): ConfidenceScored => ({
    confidence,
    type,
    timestamp: Date.now() - ageDays * 24 * 60 * 60 * 1000,
    accessCount,
  });

  test("should not decay fresh items", () => {
    const item = makeItem(8, "decision", 0);
    const effective = calculateEffectiveConfidence(item);
    expect(effective).toBeCloseTo(8, 0);
  });

  test("should decay items over time", () => {
    const item = makeItem(10, "finding", 14); // 2 weeks (one half-life for findings)
    const effective = calculateEffectiveConfidence(item);
    expect(effective).toBeLessThan(6);
    expect(effective).toBeGreaterThan(4);
  });

  test("should decay different types at different rates", () => {
    const completion = makeItem(10, "completion", 7); // 1 week (one half-life)
    const decision = makeItem(10, "decision", 7); // 1 week (1/4 half-life)
    
    const completionEffective = calculateEffectiveConfidence(completion);
    const decisionEffective = calculateEffectiveConfidence(decision);
    
    // Completion should decay more (half-life = 7 days)
    // Decision should decay less (half-life = 30 days)
    expect(completionEffective).toBeLessThan(decisionEffective);
  });

  test("should reduce effective age with access counts", () => {
    const withoutAccess = makeItem(10, "finding", 14, 0);
    const withAccess = makeItem(10, "finding", 14, 5); // 5 accesses = 10 days bonus
    
    const withoutEffective = calculateEffectiveConfidence(withoutAccess);
    const withEffective = calculateEffectiveConfidence(withAccess);
    
    expect(withEffective).toBeGreaterThan(withoutEffective);
  });

  test("should identify items for pruning", () => {
    const fresh = makeItem(5, "decision", 1);
    const ancient = makeItem(10, "completion", 90); // Very old completion
    
    expect(shouldPrune(fresh)).toBe(false);
    expect(shouldPrune(ancient)).toBe(true);
  });

  test("should provide decay metadata", () => {
    const item = makeItem(8, "finding", 7, 2);
    const info = getDecayInfo(item);
    
    expect(info.originalConfidence).toBe(8);
    expect(info.effectiveConfidence).toBeLessThan(8);
    expect(info.ageDays).toBe(7);
    expect(info.effectiveAgeDays).toBeLessThan(7); // Reduced by access bonus
    expect(info.halfLifeDays).toBe(14); // Findings half-life
    expect(typeof info.willPrune).toBe("boolean");
  });

  test("should protect errors from quick decay", () => {
    const error = makeItem(8, "error", 30);
    const completion = makeItem(8, "completion", 30);
    
    const errorEffective = calculateEffectiveConfidence(error);
    const completionEffective = calculateEffectiveConfidence(completion);
    
    // Errors have longer half-life (60 days)
    expect(errorEffective).toBeGreaterThan(completionEffective);
  });
});
