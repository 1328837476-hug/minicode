import "dotenv/config";
import { logger } from "./cli/logger.js";
import { openWorkspace } from "./cli/workspace.js";

try {
  const workspace = openWorkspace(process.argv.slice(2));
  process.chdir(workspace);
  logger.notice(`当前工作区：${workspace}`);
  const { runAgentTurn } = await import("./agent/agent.js");
  const { runCodingAgentLoop } = await import("./cli/repl.js");
  await runCodingAgentLoop(runAgentTurn);
} catch (error) {
  logger.error(error instanceof Error ? error.message : String(error));
  process.exitCode = 1;
}
