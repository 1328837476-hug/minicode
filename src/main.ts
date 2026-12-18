import "dotenv/config";
import { requestPermission } from "./cli/confirm.js";
import { logger } from "./cli/logger.js";
import { runCodingAgentLoop } from "./cli/repl.js";
import { openWorkspace } from "./cli/workspace.js";
import { parseMcpServers, type Diagnostic } from "./mcp/config.js";
import { bindStartupSignal, createMcpSession, type McpSession } from "./mcp/session.js";
import { createToolCatalog } from "./tools/catalog.js";
import { loadProject } from "./tools/project-config.js";

let session: McpSession | undefined;

try {
  const project = loadProject(openWorkspace(process.argv.slice(2)));
  logger.notice(`当前工作区：${project.workspace.root}`);
  const { runAgentTurn } = await import("./agent/agent.js");

  const report = (event: Diagnostic) => {
    const where = event.server ? ` ${event.server}` : "";
    logger.notice(`${event.code}${where}：${event.message}`);
  };  
  const catalog = createToolCatalog(report, project);
  session = createMcpSession(catalog, report);
  const startup = new AbortController();
  const stopStartup = bindStartupSignal(startup);
  try {
    const servers = parseMcpServers(project.config, report);
    logger.notice(project.hasConfig
      ? `工作区配置：${project.configPath}（配置启用的 MCP 服务 ${servers.length} 个）`
      : `未找到配置：${project.configPath}（当前工作区未配置 MCP 服务）`);
    await session.start(servers, requestPermission, startup.signal);
  } finally {
    stopStartup();
  }
  await runCodingAgentLoop((history, prompt, signal) => runAgentTurn(history, prompt, signal, catalog));
} catch (error) {
  logger.error(error instanceof Error ? error.message : String(error));
  process.exitCode = 1;
} finally {
  await session?.close();
}
