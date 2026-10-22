/**
 * Check-Backend-Agent-Contract Post Hook
 *
 * Validates backend-agent-contract.md: every refusal code registered in
 * app/agent/harness/answer.py and worded in each locale, no untyped property in a
 * hand-written tool schema, a screen taken as typed elements, and the
 * contract test present.
 *
 * This is a read-only check — it does NOT block tool calls.
 */
import { buildSafeWarning, wrapWarning, resetSuppression } from "../lib/hook-safety-guard.ts";
import { passLine } from "../lib/hook-dormancy.ts";
import { touchesPath } from "../lib/hook-scope.ts";
import { guarded } from "../lib/hook-visibility.ts";
import { printRuleHint } from "../lib/hook-rule-hint.ts";
import { MUTATING_TOOLS } from "../lib/hook-mutating-tools.ts";
import { checkAgentContract } from "../lib/backend-agent-contract.ts";

export default function checkBackendAgentContract(pi: ExtensionAPI): void {
  pi.on("tool_result", (event: { toolName?: string; content?: Array<{ type: string; text?: string }> }) => guarded("check-backend-agent-contract", event, () => {
    if (event.toolName && !MUTATING_TOOLS.has(event.toolName)) return;
    if (!touchesPath(event, ["backend/app/agent/", "backend/tests/agent/", "frontend/src/locales/"])) return;

    const issues = checkAgentContract();
    if (issues.length === 0) {
      resetSuppression("check-backend-agent-contract");
      return;
    }
    const warning = buildSafeWarning(
      event.toolName,
      "check-backend-agent-contract",
      issues,
      "run make check-backend-agent-contract for details",
    );
    if (warning === null) return;
    console.error(warning);
    return { content: wrapWarning(warning, event.content, "check-backend-agent-contract") };
  }));
}

// Direct execution (make check-backend-agent-contract): run the check and print results.
if (typeof process !== "undefined" && process.argv[1]?.endsWith("check-backend-agent-contract.ts")) {
  const issues = checkAgentContract();
  console.log("==> check-backend-agent-contract");
  if (issues.length === 0) {
    console.log(passLine("check-backend-agent-contract", "every refusal is registered and worded, every tool schema typed, the screen typed"));
    process.exit(0);
  }
  for (const issue of issues) {
    console.log(`    FAIL: ${issue}`);
  }
  printRuleHint("check-backend-agent-contract");
  console.log(`    ${issues.length} issue(s) found`);
  process.exit(1);
}
