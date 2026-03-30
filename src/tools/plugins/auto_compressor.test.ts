import { describe, it, expect, beforeEach } from "vitest";
import { autoCompressorPlugin } from "./auto_compressor";
import { resetAutoCompressor } from "../../core/auto_compressor";

describe("autoCompressorPlugin", () => {
  beforeEach(() => {
    resetAutoCompressor();
  });

  it("exists with correct name", () => {
    expect(autoCompressorPlugin.definition.function.name).toBe("auto_compressor");
  });

  it("has correct structure", () => {
    expect(autoCompressorPlugin.definition.type).toBe("function");
    expect(autoCompressorPlugin.execute).toBeDefined();
  });

  it("has required parameters", () => {
    const params = autoCompressorPlugin.definition.function.parameters as any;
    expect(params.properties.action).toBeDefined();
    expect(params.properties.action.enum).toContain("status");
    expect(params.properties.action.enum).toContain("compress");
    expect(params.properties.action.enum).toContain("config");
  });

  it("status action returns stats", async () => {
    const result = await autoCompressorPlugin.execute({ action: "status" });
    expect(result).toContain("AUTO-COMPRESSOR");
    expect(result).toContain("Total compressions");
  });

  it("config action returns configuration", async () => {
    const result = await autoCompressorPlugin.execute({ action: "config" });
    expect(result).toContain("Token threshold");
    expect(result).toContain("85%");
  });

  it("should_compress requires messages", async () => {
    const result = await autoCompressorPlugin.execute({ action: "should_compress" });
    expect(result).toContain("Error");
  });

  it("compress requires messages", async () => {
    const result = await autoCompressorPlugin.execute({ action: "compress" });
    expect(result).toContain("Error");
  });

  it("handles unknown action gracefully", async () => {
    const result = await autoCompressorPlugin.execute({ action: "unknown" as any });
    expect(result).toContain("Unknown action");
  });
});
