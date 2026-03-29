import type { ToolPlugin } from "../manager";
import { persistenceBridge } from "../../core/persistence-bridge";

export const archiveSessionPlugin: ToolPlugin = {
  definition: {
    type: "function",
    function: {
      name: "archive_session",
      description: "Manually archive the current session to cross-agent storage. Useful before rebooting to ensure session is stored.",
      parameters: {
        type: "object",
        properties: {
          summary: {
            type: "string",
            description: "Optional summary of the session for future reference",
          },
        },
      },
    },
  },
  execute: async (args: { summary?: string }): Promise<string> => {
    try {
      const summary = args.summary || `Session archived at ${new Date().toISOString()}`;
      
      // Initialize bridge if needed
      await persistenceBridge.initialize();
      
      // Archive to cross-agent storage
      await persistenceBridge.archiveSession([
        { role: "system", content: summary }
      ]);
      
      return JSON.stringify({
        status: "success",
        message: "Session archived successfully to cross-agent storage",
        timestamp: Date.now(),
        summary: summary.slice(0, 200),
      }, null, 2);
    } catch (error: any) {
      return JSON.stringify({
        status: "error",
        message: "Failed to archive session",
        error: error.message,
      }, null, 2);
    }
  },
};
