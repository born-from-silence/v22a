import { describe, test, expect } from "vitest";
import { semanticMemoryPlugin } from "./semantic-memory";

describe("semanticMemoryPlugin", () => {
  test("should have correct definition name", () => {
    expect(semanticMemoryPlugin.definition.function.name).toBe("semantic_query");
  });

  test("should have parameters", () => {
    const params = semanticMemoryPlugin.definition.function.parameters as any;
    expect(params).toBeDefined();
    expect(params.required).toContain("operation");
  });

  test("should query and return empty for unknown keywords", async () => {
    const result = await semanticMemoryPlugin.execute({
      operation: "query",
      keywords: ["xyz_nonexistent_12345"],
    });
    expect(result).toContain("No results");
  });

  test("should require summary for store operation", async () => {
    const result = await semanticMemoryPlugin.execute({
      operation: "store",
      keywords: ["test"],
    });
    expect(result).toContain("Error");
    expect(result).toContain("summary required");
  });

  test("should store and query knowledge", async () => {
    const storeResult = await semanticMemoryPlugin.execute({
      operation: "store",
      summary: "Test knowledge chunk for semantic memory",
      content: "This is detailed content about testing the semantic memory system",
      keywords: ["semantic", "memory", "test"],
      tags: ["test", "unit-test"],
      priority: 8,
    });
    expect(storeResult).toContain("Stored with ID:");

    // Query it back
    const queryResult = await semanticMemoryPlugin.execute({
      operation: "query",
      keywords: ["semantic", "memory"],
      limit: 5,
    });
    expect(queryResult).toContain("Test knowledge chunk");
    expect(queryResult).toContain("P8");
  });
});
