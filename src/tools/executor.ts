import * as fs from "node:fs";
import { requestPermission } from "../cli/confirm.js";
import { previewDiff } from "../cli/diff.js";
import { logger } from "../cli/logger.js";
import { MAX_STEPS } from "../config.js";
import { checkPermission } from "../security/permission.js";
import { pathRestriction, resolveAbsPath } from "../security/workspace.js";
import { handleToolError } from "./errors.js";
import { TOOL_REGISTRY } from "./registry.js";
import type { ToolResult } from "./types.js";

function parseArguments(rawArgs: string, required: string[]) {
  let parsed: unknown;
  try {
    parsed = JSON.parse(rawArgs);
  } catch {
    return {
      success: false as const,
      error: { code: "INVALID_JSON", message: "工具参数不是合法的 JSON" },
    };
  }

  if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) {
    return {
      success: false as const,
      error: { code: "INVALID_ARGUMENTS", message: "工具参数必须是对象" },
    };
  }

  const fields = parsed as Record<string, unknown>;
  const args: Record<string, string> = {};
  for (const key of required) {
    const value = fields[key];
    if (!Object.hasOwn(fields, key) || typeof value !== "string") {
      return {
        success: false as const,
        error: {
          code: "INVALID_ARGUMENTS",
          message: `参数 ${key} 缺失或类型错误，应为字符串`,
        },
      };
    }
    args[key] = value;
  }
  return { success: true as const, args };
}

export async function executeToolCall(name: string, rawArgs: string, step: number): Promise<ToolResult> {
  if (!Object.hasOwn(TOOL_REGISTRY, name)) {
    return {
      success: false,
      error: {
        code: "UNKNOWN_TOOL",
        message: `工具不存在：${name}`,
        details: { available: Object.keys(TOOL_REGISTRY) },
      },
    };
  }

  const tool = TOOL_REGISTRY[name];
  const parsed = parseArguments(rawArgs, tool.parameters.required);
  if (!parsed.success) return parsed;
  const { args } = parsed;

  try {
    logger.toolStart(step, MAX_STEPS, name, args);
    let fullPath: string | undefined;
    if (tool.pathArg) {
      fullPath = resolveAbsPath(args[tool.pathArg]);
      args[tool.pathArg] = fullPath;
    } else if (name === "run_check" && args.check === "run_hello") {
      fullPath = resolveAbsPath("hello.ts");
    }

    const permission = checkPermission(name, args, fullPath);
    if (permission.action === "deny") {
      return {
        success: false,
        error: { code: "PERMISSION_DENIED", message: permission.reason },
      };
    }

    const prepared = "prepare" in tool ? tool.prepare(args) : undefined;
    if (prepared && !prepared.success) return prepared;
    if (permission.action === "ask") {
      if (prepared) previewDiff(prepared.plan);
      const script = name === "run_check" && fullPath ? fs.readFileSync(fullPath) : undefined;
      const approved = await requestPermission(permission.message);
      if (!approved) {
        return {
          success: false,
          error: { code: "USER_DENIED", message: "未获得用户授权，已取消操作" },
        };
      }
      if (prepared && "apply" in tool) return tool.apply(prepared.plan);
      if (script && fullPath) {
        const reason = pathRestriction(fullPath, false);
        if (reason) return { success: false, error: { code: "PERMISSION_DENIED", message: reason } };
        if (!fs.readFileSync(fullPath).equals(script)) {
          return { success: false, error: { code: "FILE_CHANGED", message: "脚本已变化，请重新确认" } };
        }
      }
    }

    if ("fn" in tool) return tool.fn(args);
    return { success: false, error: { code: "PERMISSION_DENIED", message: "文件写入需要确认" } };
  } catch (error) {
    return handleToolError(error);
  }
}
