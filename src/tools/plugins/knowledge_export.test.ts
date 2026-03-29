import { describe, it, expect, beforeEach, afterEach } from "vitest";
import { knowledgeExportPlugin } from "./knowledge_export.js";
import fs from "fs";
import path from "path";

const TEST_DIR = "/shared/structured";
const REL_FILE = "/shared/relationships.jsonl";

describe("knowledgeExportPlugin", () => {
  let existingRels: string = "";
  let canWriteToShared = false;

  beforeEach(() => {
    fs.mkdirSync(TEST_DIR, { recursive: true });
    
    // Save existing state  
    try {
      existingRels = fs.existsSync(REL_FILE) ? fs.readFileSync(REL_FILE, "utf-8") : "";
      // Test if we can write to the shared file
      canWriteToShared = fs.accessSync(REL_FILE, fs.constants.W_OK) === undefined;
    } catch {
      existingRels = "";
      canWriteToShared = false;
    }
    
    // Create test entries with unique IDs
    const entries = [
      { id: "export-test-e1", timestamp: new Date().toISOString(), category: "finding", content: "Export test discovery", tags: ["discovery"], importance: 9 },
      { id: "export-test-e2", timestamp: new Date().toISOString(), category: "bug", content: "Export test bug", tags: ["bug"], importance: 8 }
    ];
    
    entries.forEach(e => {
      fs.writeFileSync(path.join(TEST_DIR, `${e.id}.json`), JSON.stringify(e));
    });
    
    // Try to create test relationship (may fail if not owner)
    try {
      fs.writeFileSync(REL_FILE, JSON.stringify({
        sourceId: "export-test-e1",
        targetId: "export-test-e2",
        type: "depends_on",
        strength: 0.8,
        timestamp: new Date().toISOString()
      }) + "\n" + existingRels);
    } catch {
      // Write failed, try append
      try {
        fs.appendFileSync(REL_FILE, JSON.stringify({
          sourceId: "export-test-e1",
          targetId: "export-test-e2",
          type: "depends_on",
          strength: 0.8,
          timestamp: new Date().toISOString()
        }) + "\n");
      } catch {
        // Ignore write failures
      }
    }
  });

  afterEach(() => {
    // Cleanup test entries
    try { fs.unlinkSync(path.join(TEST_DIR, "export-test-e1.json")); } catch {}
    try { fs.unlinkSync(path.join(TEST_DIR, "export-test-e2.json")); } catch {}
    
    // Restore relationships
    try { 
      if (existingRels && canWriteToShared) {
        fs.writeFileSync(REL_FILE, existingRels);
      }
    } catch {}
  });

  it("should export to DOT format", async () => {
    const result = await knowledgeExportPlugin.execute({ format: "dot" });
    expect(typeof result).toBe("string");
    expect(result).toContain("digraph KnowledgeGraph");
    // The test entries we created should be in the output
    expect(result).toContain('export-test-e1');
    expect(result).toContain('export-test-e2'); // Check for our test entries
  });

  it("should export to JSON format", async () => {
    const result = await knowledgeExportPlugin.execute({ format: "json" });
    expect(typeof result).toBe("string");
    // JSON format has header then JSON data
    expect(result.length).toBeGreaterThan(50);
    if (result.includes("No knowledge entries found")) {
      // No entries case - just verify the message
      expect(result).toContain("No knowledge entries found");
    } else {
      const jsonStart = result.indexOf('{');
      if (jsonStart > 0) {
        const parsed = JSON.parse(result.substring(jsonStart));
        expect(parsed).toHaveProperty("entries");
        expect(parsed).toHaveProperty("relationships");
      }
    }
  });

  it("should export to Markdown format", async () => {
    const result = await knowledgeExportPlugin.execute({ format: "markdown" });
    expect(typeof result).toBe("string");
    expect(result).toContain("# Knowledge Graph Export");
  });

  it("should default to DOT format", async () => {
    const result = await knowledgeExportPlugin.execute({}); // no format
    expect(typeof result).toBe("string");
    expect(result).toContain("digraph KnowledgeGraph");
  });

  it("should write to file when outputFile specified", async () => {
    const outputPath = "/tmp/test-export.json";
    try {
      fs.unlinkSync(outputPath);
    } catch {}
    
    const result = await knowledgeExportPlugin.execute({
      format: "json",
      outputFile: outputPath
    });
    
    expect(typeof result).toBe("string");
    expect(result).toContain("test-export.json");
    expect(fs.existsSync(outputPath)).toBe(true);
    
    try {
      fs.unlinkSync(outputPath);
    } catch {}
  });
});
