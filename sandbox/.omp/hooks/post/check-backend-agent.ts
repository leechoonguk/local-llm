import type { ExtensionAPI } from "@oh-my-pi/pi-coding-agent";
import { buildSafeWarning, wrapWarning, resetSuppression } from "../lib/hook-safety-guard.ts";
import { guarded } from "../lib/hook-visibility.ts";
import { checkAgentSync } from "../lib/backend-agent.ts";
import { passLine } from "../lib/hook-dormancy.ts";
import { printRuleHint } from "../lib/hook-rule-hint.ts";
import { touchesPath } from "../lib/hook-scope.ts";
import { MUTATING_TOOLS } from "../lib/hook-mutating-tools.ts";

/**
 * Check-Backend-Agent Post Hook
 *
 * Validates backend-agent.md: the LLM SDK and the OpenTelemetry export each have one owning
 * module, `app.agent` is imported only by the entry points that start a turn,
 * the agent reaches data through services, every tool is named after its file,
 * and the store namespace is spelled once. The measurement lives in
 * `lib/backend-agent.ts`.
 *
 * This is a read-only check — it does NOT block tool calls.
 */

export default function checkBackendAgent(pi: ExtensionAPI): void {
  pi.on("tool_result", (event: { toolName?: string; content?: Array<{ type: string; text?: string }> }) => guarded("check-backend-agent", event, () => {
    if (!touchesPath(event, ["backend/"])) return;
    if (event.toolName && !MUTATING_TOOLS.has(event.toolName)) return;

    const issues = checkAgentSync();
    if (issues.length === 0) {
      resetSuppression("check-backend-agent");
      return;
    }
    const warning = buildSafeWarning(
      event.toolName,
      "check-backend-agent",
      issues,
      "run make check-backend-agent for details",
    );
    if (warning === null) return;
    console.error(warning);
    return { content: wrapWarning(warning, event.content, "check-backend-agent") };
  }));
}

// Direct execution (make check-backend-agent): run the check and print results.
if (typeof process !== "undefined" && process.argv[1]?.endsWith("check-backend-agent.ts")) {
  const issues = checkAgentSync();
  console.log("==> check-backend-agent");
  if (issues.length === 0) {
    console.log(passLine("check-backend-agent", "agent boundaries hold (confined SDKs, one agent constructor, bounded and traced runs, no process-memory persistence, conversation memory on its thread, pinned harness and checkpointer, direction, reach, tool names, store keys, vocabulary)"));
    process.exit(0);
  }
  for (const issue of issues) {
    console.log(`    FAIL: ${issue}`);
  }
  printRuleHint("check-backend-agent");
  console.log(`    ${issues.length} issue(s) found`);
  process.exit(1);
}
