import { describe, it, expect } from "vitest";
import { applySuggestionsPlugin } from "./apply_suggestions";

describe("applySuggestionsPlugin", () => {
  it("exists with the correct name", () => {
    expect(applySuggestionsPlugin).toBeDefined();
    expect((applySuggestionsPlugin as any).definition.function.name).toBe("apply_suggestions");
  });

  it("has correct structure", () => {
    expect((applySuggestionsPlugin as any).definition.type).toBe("function");
    expect((applySuggestionsPlugin as any).definition.function.parameters.type).toBe("object");
  });

  it("has a description", () => {
    expect((applySuggestionsPlugin as any).definition.function.description).toBeTruthy();
    expect((applySuggestionsPlugin as any).definition.function.description.length).toBeGreaterThan(0);
  });

  it("has required parameter definitions", () => {
    const params = (applySuggestionsPlugin as any).definition.function.parameters.properties;
    expect(params).toHaveProperty("mode");
    expect(params).toHaveProperty("threshold");
    expect(params).toHaveProperty("max_links");
    expect(params).toHaveProperty("source_id");
  });

  it("has valid mode enum", () => {
    const modeEnum = (applySuggestionsPlugin as any).definition.function.parameters.properties.mode.enum;
    expect(modeEnum).toContain("auto");
    expect(modeEnum).toContain("review");
    expect(modeEnum).toContain("apply");
    expect(modeEnum).toContain("dry_run");
    expect(modeEnum.length).toBe(4);
  });
});
