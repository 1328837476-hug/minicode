import * as fs from "node:fs";
import { requestPermission } from "../cli/confirm.js";
import { previewDiff } from "../cli/diff.js";
import { pathRestriction } from "../security/workspace.js";
import { existingDirectory } from "./builtin/create-directory.js";
import { cancelled, toolFailure } from "./errors.js";
import { TOOL_REGISTRY } from "./registry.js";
import type { ToolDef, ToolResult } from "./types.js";

type ApprovalRequest = {
  name: string;
  tool: ToolDef;
  args: Record<string, string>;
  fullPath?: string;
  message: string;
  signal?: AbortSignal;
};

export type Confirm = (message: string, isEdit: boolean, expand?: () => void) => Promise<boolean>;

export function createTurnApproval(prompt = requestPermission, signal?: AbortSignal): Confirm {
  let editsApproved = false;
  return async (message, isEdit, expand) => {
    if (isEdit && editsApproved) return true;
    const choice = await prompt(message, isEdit, expand, signal);
    signal?.throwIfAborted();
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
  const { name, tool, args, fullPath, message, signal } = request;
  if (signal?.aborted) return cancelled();

  function approvalFailure(approved: boolean) {
    if (signal?.aborted) return cancelled();
    if (!approved) return toolFailure("USER_DENIED", "未获得用户授权，已取消操作");
  }

  if ("prepare" in tool) {
    const prepared = tool.prepare(args);
    if (!prepared.success) return prepared;
    const { plan } = prepared;
    if (plan.action === "create" && plan.missingParent && !TOOL_REGISTRY.create_directory) {
      return toolFailure("PERMISSION_DENIED", "父目录不存在，创建目录工具已停用");
    }
    const isEdit = name === "edit_file" && plan.action !== "delete";
    const failure = approvalFailure(await confirm(message, isEdit, previewDiff(plan)));
    return failure ?? tool.apply(plan);
  }

  if (!fullPath || (name !== "create_directory" && name !== "run_check")) {
    return toolFailure("PERMISSION_DENIED", "未配置审批流程");
  }
  if (name === "create_directory") {
    const existing = existingDirectory(fullPath);
    if (existing) return existing;
    const failure = approvalFailure(await confirm(message, true));
    return failure ?? tool.fn(args, { signal });
  }

  const script = fs.readFileSync(fullPath);
  const failure = approvalFailure(await confirm(message, false));
  if (failure) return failure;

  const reason = pathRestriction(fullPath, false);
  if (reason) return toolFailure("PERMISSION_DENIED", reason);
  if (!fs.readFileSync(fullPath).equals(script)) {
    return toolFailure("FILE_CHANGED", "脚本已变化，请重新确认");
  }
  return tool.fn(args, { signal });
}
