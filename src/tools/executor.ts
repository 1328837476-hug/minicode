import { logger } from "../cli/logger.js";
import { MAX_STEPS } from "../config.js";
import { checkPermission } from "../security/permission.js";
import { resolveAbsPath } from "../security/workspace.js";
import { createTurnApproval, executeWithApproval, type Confirm } from "./approval.js";
import { cancelled, handleToolError, toolFailure } from "./errors.js";
import { TOOL_REGISTRY } from "./registry.js";
import type { ToolResult } from "./types.js";
import { parseArguments } from "./validator.js";

export async function executeToolCall(
  name: string,
  rawArgs: string,
  step: number,
  confirm?: Confirm,
  signal?: AbortSignal,
): Promise<ToolResult> {
  if (signal?.aborted) return cancelled();
  if (!Object.hasOwn(TOOL_REGISTRY, name)) {
    return toolFailure("UNKNOWN_TOOL", `工具不存在：${name}`, { available: Object.keys(TOOL_REGISTRY) });
  }

  const tool = TOOL_REGISTRY[name];
  const parsed = parseArguments(rawArgs, tool.parameters);
  if (!parsed.success) return parsed;
  const { args } = parsed;
  try {
    logger.toolStart(step, MAX_STEPS, name, args);
    let fullPath: string | undefined;
    if (tool.pathArg) {
      if (name === "create_directory" && !args[tool.pathArg].trim()) {
        return toolFailure("INVALID_ARGUMENTS", "目录路径不能为空");
      }
      fullPath = resolveAbsPath(args[tool.pathArg]);
      args[tool.pathArg] = fullPath;
    }

    const permission = checkPermission(name, args, fullPath);
    if (permission.action === "deny") return toolFailure("PERMISSION_DENIED", permission.reason);

    if (permission.action === "ask") {
      return await executeWithApproval(
        {
          name,
          tool,
          args,
          fullPath: permission.script ?? fullPath,
          message: permission.message,
          signal,
        },
        confirm ?? createTurnApproval(undefined, signal),
      );
    }

    if ("fn" in tool) return await tool.fn(args, { signal });
    return toolFailure("PERMISSION_DENIED", "文件写入需要确认");
  } catch (error) {
    return handleToolError(error, signal);
  }
}
