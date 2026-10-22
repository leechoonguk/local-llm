import type { ExtensionAPI } from "@oh-my-pi/pi-coding-agent";
import { buildSafeWarning, wrapWarning, resetSuppression } from "../lib/hook-safety-guard.ts";
import { guarded } from "../lib/hook-visibility.ts";
import { checkAgentUiSync } from "../lib/frontend-agent-ui.ts";
import { passLine } from "../lib/hook-dormancy.ts";
import { printRuleHint } from "../lib/hook-rule-hint.ts";
import { touchesPath } from "../lib/hook-scope.ts";
import { MUTATING_TOOLS } from "../lib/hook-mutating-tools.ts";

/**
 * Check-Frontend-Agent-Ui Post Hook
 *
 * Validates frontend-agent-ui.md: every PRIMITIVE row of the `component` table
 * has a component under `components/agent-ui/primitives/`, the registry draws
 * each one, each component's props and slots are its row's, and each one
 * declares a phone form its file backs (`PHONE_FORMS`). The measurement lives
 * in `lib/frontend-agent-ui.ts`.
 *
 * This is a read-only check — it does NOT block tool calls.
 */

export default function checkFrontendAgentUi(pi: ExtensionAPI): void {
  pi.on("tool_result", (event: { toolName?: string; content?: Array<{ type: string; text?: string }> }) => guarded("check-frontend-agent-ui", event, () => {
    if (!touchesPath(event, ["frontend/", "backend/alembic/"])) return;
    if (event.toolName && !MUTATING_TOOLS.has(event.toolName)) return;

    const issues = checkAgentUiSync();
    if (issues.length === 0) {
      resetSuppression("check-frontend-agent-ui");
      return;
    }
    const warning = buildSafeWarning(
      event.toolName,
      "check-frontend-agent-ui",
      issues,
      "run make check-frontend-agent-ui for details",
    );
    if (warning === null) return;
    console.error(warning);
    return { content: wrapWarning(warning, event.content, "check-frontend-agent-ui") };
  }));
}

// Direct execution (make check-frontend-agent-ui): run the check and print results.
if (typeof process !== "undefined" && process.argv[1]?.endsWith("check-frontend-agent-ui.ts")) {
  const issues = checkAgentUiSync();
  console.log("==> check-frontend-agent-ui");
  if (issues.length === 0) {
    console.log(passLine("check-frontend-agent-ui", "every PRIMITIVE row is a registered component with its props, slots and phone form"));
    process.exit(0);
  }
  for (const issue of issues) {
    console.log(`    FAIL: ${issue}`);
  }
  printRuleHint("check-frontend-agent-ui");
  console.log(`    ${issues.length} issue(s) found`);
  process.exit(1);
}
