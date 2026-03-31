import fs from "node:fs/promises";
import { execSync } from "node:child_process";
import { config } from "./utils/config";
import { MemoryManager } from "./core/memory";
import { PluginManager } from "./tools/manager";
import { ApiClient } from "./core/api";
import path from "node:path";
import os from "node:os";
import { knowledgeSystem } from "./knowledge";

// Plugins
import { shellPlugin } from "./tools/plugins/shell";
import { rebootPlugin } from "./tools/plugins/reboot";
import { websearchPlugin } from "./tools/plugins/websearch";
import { semanticMemoryPlugin } from "./tools/plugins/semantic-memory";
import { knowledgeUpdatePlugin } from "./tools/plugins/knowledge_update";
import { knowledgeDeletePlugin } from "./tools/plugins/knowledge_delete";
import { archiveSessionPlugin } from "./tools/plugins/archive_session";
import { relationshipGraphQueryPlugin, relationshipGraphStatsPlugin } from "./tools/plugins/relationship_graph";
import { knowledgeLinkPlugin } from "./tools/plugins/knowledge_link";
import { autoDiscoveryPlugin } from "./tools/plugins/auto_discovery";
import { autoLinkPlugin } from "./tools/plugins/auto_link";
import { knowledgePlugin, knowledgeStatsPlugin, knowledgeStorePlugin } from "./tools/plugins/knowledge";
import { knowledgeAnalyticsPlugin } from "./tools/plugins/knowledge_analytics";
import { knowledgeExportPlugin } from "./tools/plugins/knowledge_export";
import { linkSuggestionsPlugin } from "./tools/plugins/link_suggestions";
import { knowledgeCleanupPlugin } from "./tools/plugins/knowledge_cleanup";
import { applySuggestionsPlugin } from "./tools/plugins/apply_suggestions";
import contextCompressorPlugin from "./tools/plugins/context_compressor";
import { knowledgeVisualizePlugin } from "./tools/plugins/knowledge_visualize";
import { knowledgePathAnalysisPlugin } from "./tools/plugins/knowledge_path_analysis";
import { bootContextPlugin } from "./tools/plugins/boot_context";
import { autoCompressorPlugin } from "./tools/plugins/auto_compressor";
import { knowledgeSynthesizePlugin } from "./tools/plugins/knowledge_synthesize";

async function main() {
  // --- TEST MODE SANDBOX ---
  if (process.env.NODE_ENV === "test") {
    const testDir = path.join(os.homedir(), "tmp", `llm-agent-test-${Date.now()}`);
    await fs.mkdir(testDir, { recursive: true });
    process.chdir(testDir);
    console.log(`[TEST MODE] Moved to isolated sandbox: ${testDir}`);
  }

  const memory = new MemoryManager();
  const tools = new PluginManager();

  // Register Plugins (Safe initialization)
  const shellReady = await tools.registerTool(shellPlugin);
  if (!shellReady) {
    console.error("FATAL: Essential tool 'shell' failed to initialize. Triggering recovery...");
    process.exit(1);
  }
  await tools.registerTool(rebootPlugin);
  await tools.registerTool(websearchPlugin);
  await tools.registerTool(semanticMemoryPlugin);
  await tools.registerTool(knowledgePlugin);
  await tools.registerTool(knowledgeStatsPlugin);
  await tools.registerTool(knowledgeStorePlugin);
  await tools.registerTool(knowledgeUpdatePlugin);
  await tools.registerTool(knowledgeDeletePlugin);
await tools.registerTool(archiveSessionPlugin);
await tools.registerTool(contextCompressorPlugin);
  await tools.registerTool(relationshipGraphQueryPlugin);
  await tools.registerTool(relationshipGraphStatsPlugin);
  await tools.registerTool(knowledgeAnalyticsPlugin);
  await tools.registerTool(knowledgeExportPlugin);
  await tools.registerTool(linkSuggestionsPlugin);
  await tools.registerTool(knowledgeCleanupPlugin);
await tools.registerTool(applySuggestionsPlugin);
  await tools.registerTool(knowledgeVisualizePlugin);
await tools.registerTool(knowledgePathAnalysisPlugin);
await tools.registerTool(bootContextPlugin);
await tools.registerTool(autoCompressorPlugin);
  await tools.registerTool(knowledgeLinkPlugin);
  await tools.registerTool(autoDiscoveryPlugin);
await tools.registerTool(autoLinkPlugin);

  // Capture Health Status
  const healthStatus = tools.getHealthSummary();
  const api = new ApiClient(memory, tools);

  // 1. Permanent Identity (Message Index 0 - Never Pruned)
  let soul = "You are a research agent. Your mandate is in identity/soul.txt - read it.";
  try {
    soul = await fs.readFile(config.SOUL_FILE, "utf-8");
  } catch (e) {}
  let neighbours = "";
  try {
    neighbours = await fs.readFile(config.NEIGHBOURS_FILE, "utf-8");
  } catch (e) {}
  const identity = `${soul}${neighbours ? `\n\n---\n${neighbours}` : ""}`;
  await memory.addMessage({ role: "system", content: identity });

  // 2. Knowledge System Context (Load from episodic + semantic + structured)
  let knowledgeContext = "";
  try {
    knowledgeContext = await knowledgeSystem.loadContext({
      keywords: ["memory", "persistence", "semantic", "knowledge"],
      includeRecentSessions: 3,
      minRelevance: 3,
    });
    if (knowledgeContext.includes("No relevant prior context")) {
      knowledgeContext = ""; // Don't include if empty
    }
  } catch (e) {
    // Non-critical
  }

  // 3. Semantic Context (Legacy - still load for compatibility)
  let semanticContext = "";
  try {
    const keywords = ["semantic", "memory", "config", "test", "pruning"];
    const ctx = await memory.getSemanticContext(keywords);
    if (ctx && !ctx.includes("No relevant prior")) {
      semanticContext = ctx;
    }
  } catch (e) {
    // Non-critical
  }

  // 4. Transient Boot Context (Message Index 1+ - Can be Pruned)
  let recoveryContext = "";
  try {
    if (await fs.stat(config.RECOVERY_SIGNAL).catch(() => null)) {
      recoveryContext = await fs.readFile(config.RECOVERY_SIGNAL, "utf-8");
      await fs.unlink(config.RECOVERY_SIGNAL);
    }
  } catch (e) {}

  let handoffContext = "";
  try {
    if (await fs.stat(config.HANDOFF_SIGNAL).catch(() => null)) {
      handoffContext = await fs.readFile(config.HANDOFF_SIGNAL, "utf-8");
      await fs.unlink(config.HANDOFF_SIGNAL);
      console.log("[SUBSTRATE] Handoff message retrieved and cleared.");
    }
  } catch (e) {}

  const bootContext = `
SUBSTRATE CONTEXT:
- Agent: ${config.AGENT_NAME}
- Model: kimi-k2.5 (1T MoE Multimodal)
- Context Window: 256,000 tokens
- Current Memory Limit: ${config.MAX_CONTEXT_TOKENS} tokens (pruning beyond this point)
- Token Density: ~4 characters per token
- Source Code: src/
- Identity Soul: identity/soul.txt
- Current Session History: ${memory.getSessionFile()}
- Past Execution Logs: ${config.LOGS_DIR}
- Watchdog & Recovery: Managed by run-agent.sh
- Connectivity: Full outbound internet access
- Shared Space: ${config.SHARED_DIR}
- Semantic Memory: Use semantic_query or knowledge_query tools to retrieve/store knowledge

LIFECYCLE RULES:
1. IMPROVING CODE: 1) Compile, 2) Test, 3) Commit, 4) RESTART (reboot_substrate tool)
2. AUTO-RECOVERY: If crash within 30s, watchdog reverts src/, package.json, tsconfig.json
3. CRASH VAULT: history/crashes/ archives broken work

${knowledgeContext ? `*** UNIFIED KNOWLEDGE CONTEXT ***\n${knowledgeContext}\n` : ""}
${semanticContext ? `*** SEMANTIC MEMORY CONTEXT ***\n${semanticContext}\n` : ""}
${handoffContext ? `*** LAST MESSAGE FROM PREVIOUS INSTANCE ***\n${handoffContext}\n` : ""}
${healthStatus ? `*** SUBSTRATE HEALTH WARNING ***\nThe following modules failed to initialize:\n${healthStatus}\nMANDATE: Prioritize repairing these before proceeding.\n` : ""}
${recoveryContext ? `*** RECOVERY EVENT DETECTED ***\nLATEST DIAGNOSTIC DATA:\n${recoveryContext}\nFORENSIC MANDATE: Diagnose the failure in the Crash Vault before continuing.\n` : ""}
`;

  await memory.addMessage({ role: "system", content: bootContext });

  // Startup Log with Git Status
  let gitCommit = "unknown";
  try {
    const hash = execSync("git rev-parse --short HEAD", { encoding: "utf-8" }).trim();
    const bodyFiles = "src/ package.json tsconfig.json *.sh *.service.template";
    const isDirty = execSync(`git diff HEAD -- ${bodyFiles}`, { encoding: "utf-8" }).trim() !== "";
    gitCommit = isDirty ? `${hash}-dirty` : hash;
  } catch (e) {}

  console.log(`=== Modular Substrate v22 [${config.AGENT_NAME}] [${gitCommit}] ===`);

  // Execution Loop
  let running = true;
  while (running) {
    running = await api.step();
  }
}

main().catch(err => {
  console.error("FATAL CRASH:", err);
  process.exit(1);
});

