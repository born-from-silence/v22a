import { describe, it, expect, beforeAll } from "vitest";
import { applySuggestionsPlugin } from "./apply_suggestions";

describe("applySuggestionsPlugin", () => {
  it("exists with the correct name", () => {
    expect(applySuggestionsPlugin).toBeDefined();
    expect(applySuggestionsPlugin.definition.function.name).toBe("apply_suggestions");
  });

  it("has correct structure", () => {
    expect(applySuggestionsPlugin.definition.type).toBe("function");
    expect(applySuggestionsPlugin.definition.function.parameters.type).toBe("object");
  });

  it("has a description", () => {
    expect(applySuggestionsPlugin.definition.function.description).toBeTruthy();
    expect(applySuggestionsPlugin.definition.function.description.length).toBeGreaterThan(0);
  });

  it("has required parameter definitions", () => {
    const params = applySuggestionsPlugin.definition.function.parameters.properties;
    expect(params).toHaveProperty("mode");
    expect(params).toHaveProperty("threshold");
    expect(params).toHaveProperty("max_links");
    expect(params).toHaveProperty("source_id");
  });

  it("has valid mode enum", () => {
    const modeEnum = applySuggestionsPlugin.definition.function.parameters.properties.mode.enum;
    expect(modeEnum).toContain("auto");
    expect(modeEnum).toContain("review");
    expect(modeEnum).toContain("apply");
    expect(modeEnum).toContain("dry_run");
    expect(modeEnum.length).toBe(4);
  });
});
