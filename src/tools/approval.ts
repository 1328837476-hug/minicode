import * as fs from "node:fs";
import { requestPermission } from "../cli/confirm.js";
import { previewDiff } from "../cli/diff.js";
import { pathRestriction } from "../security/workspace.js";
import { existingDirectory } from "./builtin/create-directory.js";
import { TOOL_REGISTRY } from "./registry.js";
import type { ToolDef, ToolResult } from "./types.js";

type ApprovalRequest = {
  name: string;
  tool: ToolDef;
  args: Record<string, string>;
  fullPath?: string;
  message: string;
};

export type Confirm = (message: string, isEdit: boolean, expand?: () => void) => Promise<boolean>;

export function createTurnApproval(prompt = requestPermission): Confirm {
  let editsApproved = false;
  return async (message, isEdit, expand) => {
    if (isEdit && editsApproved) return true;
    const choice = await prompt(message, isEdit, expand);
    if (isEdit && choice === "turn") {
      editsApproved = true;
      return true;
    }
    return choice === "once";
  };
}

export async function executeWithApproval(
  request: ApprovalRequest,
  confirm: Confirm,
): Promise<ToolResult> {
  const { name, tool, args, fullPath, message } = request;
  const denied = {
    success: false as const,
    error: { code: "USER_DENIED", message: "未获得用户授权，已取消操作" },
  };

  if ("prepare" in tool) {
    const prepared = tool.prepare(args);
    if (!prepared.success) return prepared;
    if (prepared.plan.action === "create" && prepared.plan.missingParent && !TOOL_REGISTRY.create_directory) {
      return { success: false, error: { code: "PERMISSION_DENIED", message: "父目录不存在，创建目录工具已停用" } };
    }
    const expand = previewDiff(prepared.plan);
    const isEdit = name === "edit_file" && prepared.plan.action !== "delete";
    if (!(await confirm(message, isEdit, expand))) return denied;
    return tool.apply(prepared.plan);
  }

  if (name === "create_directory" && fullPath) {
    const existing = existingDirectory(fullPath);
    if (existing) return existing;
    if (!(await confirm(message, true))) return denied;
    return tool.fn(args);
  }

  if (name !== "run_check" || !fullPath) {
    return {
      success: false,
      error: { code: "PERMISSION_DENIED", message: "未配置审批流程" },
    };
  }

  const script = fs.readFileSync(fullPath);
  if (!(await confirm(message, false))) return denied;

  const reason = pathRestriction(fullPath, false);
  if (reason) {
    return { success: false, error: { code: "PERMISSION_DENIED", message: reason } };
  }
  if (!fs.readFileSync(fullPath).equals(script)) {
    return { success: false, error: { code: "FILE_CHANGED", message: "脚本已变化，请重新确认" } };
  }
  return tool.fn(args);
}
