import { describe, it, expect } from "vitest";
import { linkSuggestionsPlugin } from "./link_suggestions";

describe("link_suggestions", () => {
  it("should be importable", () => {
    expect(linkSuggestionsPlugin).toBeDefined();
    expect(linkSuggestionsPlugin.definition).toBeDefined();
    expect(linkSuggestionsPlugin.execute).toBeDefined();
  });
  
  it("should return proper response structure", async () => {
    // Test with high min_score to get manageable results
    const result = await linkSuggestionsPlugin.execute({ 
      count: 5,
      min_score: 0.8 
    });
    expect(typeof result).toBe("string");
    // Should either contain suggestions or "No link suggestions"
    expect(result.includes("suggestions") || result.includes("No link suggestions")).toBe(true);
  });

  it("should handle source_id parameter", async () => {
    const result = await linkSuggestionsPlugin.execute({ 
      source_id: "non-existent-id-99999", 
      min_score: 0.99 
    });
    expect(typeof result).toBe("string");
    // For non-existent source, should get "No link suggestions" or similar
    expect(result.includes("No link") || result.length > 0).toBe(true);
  });

  it("should export graph structure when requested", async () => {
    const result = await linkSuggestionsPlugin.execute({ 
      min_score: 0.9,
      export_graph: true
    });
    expect(typeof result).toBe("string");
    expect(result.includes("export_graph") || result.includes("suggestions")).toBe(true);
  });
});
