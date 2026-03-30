import { describe, it, expect } from "vitest";
import { knowledgePathAnalysisPlugin } from "./knowledge_path_analysis";

describe("knowledgePathAnalysisPlugin", () => {
  it("exists with correct name", () => {
    expect(knowledgePathAnalysisPlugin.definition.function.name).toBe("knowledge_path_analysis");
  });

  it("has correct structure", () => {
    expect(knowledgePathAnalysisPlugin).toHaveProperty("definition");
    expect(knowledgePathAnalysisPlugin).toHaveProperty("execute");
    expect(typeof knowledgePathAnalysisPlugin.execute).toBe("function");
    expect(knowledgePathAnalysisPlugin.definition.type).toBe("function");
    expect(knowledgePathAnalysisPlugin.definition.function).toBeDefined();
  });

  it("has required parameter definitions", () => {
    const params = knowledgePathAnalysisPlugin.definition.function.parameters;
    expect(params).toBeDefined();
    expect(params.type).toBe("object");
    expect(params.properties).toHaveProperty("action");
    expect(params.required).toContain("action");
    
    const actionSchema = params.properties.action;
    expect(actionSchema.enum).toContain("path");
    expect(actionSchema.enum).toContain("hubs");
    expect(actionSchema.enum).toContain("strength");
  });

  it("should return graph strength metrics", async () => {
    const result = await knowledgePathAnalysisPlugin.execute({
      action: "strength"
    });
    
    expect(result).toContain("[PATH ANALYSIS]");
    expect(result).toContain("Graph connectivity metrics");
  });
});
