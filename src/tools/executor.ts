import { logger, terminalText } from "../cli/logger.js";
import { MAX_STEPS } from "../config.js";
import { checkPermission } from "../security/permission.js";
import { createTurnApproval, executeWithApproval, type Confirm } from "./approval.js";
import { cancelled, handleToolError, toolFailure } from "./errors.js";
import { createToolCatalog, type ExternalEntry, type ToolSnapshot } from "./catalog.js";
import type { ToolResult } from "./types.js";
import { parseArguments } from "./validator.js";

async function executeExternal(
  entry: ExternalEntry,
  rawArgs: string,
  step: number,
  snapshot: ToolSnapshot,
  confirm: Confirm,
  signal?: AbortSignal,
): Promise<ToolResult> {
  if (!snapshot.isActive(entry)) return toolFailure("MCP_DISCONNECTED", "外部工具已断开");
  const parsed = entry.parse(rawArgs);
  if (!parsed.success) return parsed;
  if (signal?.aborted) return cancelled();
  const { name } = entry.spec.function;
  const message = [
    `是否调用 MCP 服务「${entry.serverId}」的 ${entry.rawName}？`,
    `别名：${name}`,
    `参数：${terminalText(JSON.stringify(parsed.args))}`,
  ].join("\n");
  const approved = await confirm(message, false);
  if (signal?.aborted) return cancelled();
  if (!approved) return toolFailure("USER_DENIED", "用户拒绝调用外部工具");
  if (!snapshot.isActive(entry)) return toolFailure("MCP_DISCONNECTED", "审批期间外部工具已断开");
  logger.mcpStart(step, MAX_STEPS, entry.serverId, name);
  const started = performance.now();
  const result = await entry.invoke(parsed.args, signal);
  const elapsed = performance.now() - started;
  if (result.success) logger.mcpOutcome(name, true, "", result.data, elapsed);
  else if (result.error.details?.source === "mcp") {
    logger.mcpOutcome(name, false, result.error.code, result.error.details, elapsed);
  }
  return result;
}

export async function executeToolCall(
  name: string,
  rawArgs: string,
  step: number,
  confirm?: Confirm,
  signal?: AbortSignal,
  snapshot: ToolSnapshot = createToolCatalog().snapshot(),
): Promise<ToolResult> {
  if (signal?.aborted) return cancelled();
  const entry = snapshot.get(name);
  if (!entry || (entry.kind === "builtin" && !snapshot.isActive(entry))) {
    return toolFailure("UNKNOWN_TOOL", `工具不存在：${name}`, {
      available: snapshot.specs.map(spec => spec.function.name).filter(candidate => {
        const current = snapshot.get(candidate);
        return current && snapshot.isActive(current);
      }),
    });
  }
  try {
    const approve = confirm ?? createTurnApproval(undefined, signal);
    if (entry.kind === "mcp") return await executeExternal(entry, rawArgs, step, snapshot, approve, signal);

    const { workspace } = snapshot.project;
    const tool = entry.tool;
    const parsed = parseArguments(rawArgs, tool.parameters);
    if (!parsed.success) return parsed;
    const { args } = parsed;
    logger.toolStart(step, MAX_STEPS, name, args);
    let fullPath: string | undefined;
    if (tool.pathArg) {
      if (name === "create_directory" && !args[tool.pathArg].trim()) {
        return toolFailure("INVALID_ARGUMENTS", "目录路径不能为空");
      }
      fullPath = workspace.resolve(args[tool.pathArg]);
      args[tool.pathArg] = fullPath;
    }

    const permission = checkPermission(snapshot.project, name, args, fullPath);
    if (permission.action === "deny") return toolFailure("PERMISSION_DENIED", permission.reason);

    if (permission.action === "ask") {
      return await executeWithApproval(
        {
          snapshot,
          name,
          tool,
          args,
          fullPath: permission.script ?? fullPath,
          message: permission.message,
          signal,
        },
        approve,
      );
    }

    if ("fn" in tool) return await tool.fn(args, { workspace, signal });
    return toolFailure("PERMISSION_DENIED", "文件写入需要确认");
  } catch (error) {
    if (entry.kind === "mcp") {
      if (signal?.aborted || (error instanceof Error && error.name === "AbortError")) return cancelled();
      return toolFailure("MCP_PROTOCOL_ERROR", "外部调用失败");
    }
    return handleToolError(error, signal);
  }
}
