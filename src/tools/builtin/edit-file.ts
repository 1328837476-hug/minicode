import * as fs from "node:fs";
import * as path from "node:path";
import type { Workspace } from "../../security/workspace.js";
import { toolFailure } from "../errors.js";
import { matchesSnapshot, readTextSnapshot } from "../file-snapshot.js";
import { createDirectory } from "./create-directory.js";
import type { EditPlan, PrepareEditResult, ToolDef, ToolResult } from "../types.js";

export const editFileTool: ToolDef = {
  pathArg: "path",
  description:
    "替换 UTF-8 文本文件中第一个匹配的文本。old_str 为空时新建或覆盖文件，启用目录创建时会同时补齐缺少的父目录。",
  parameters: {
    type: "object",
    properties: {
      path: {
        type: "string",
        description: "文件的绝对路径或工作区相对路径。",
      },
      old_str: {
        type: "string",
        description: "精确匹配的原文，只替换第一处。空字符串表示新建或整份覆盖。",
      },
      new_str: {
        type: "string",
        description: "替换文本。old_str 为空时传入完整文件内容。",
      },
    },
    required: ["path", "old_str", "new_str"],
  },
  prepare: (args, workspace) => prepareEdit(args.path, args.old_str, args.new_str, workspace),
  apply: applyEdit,
};

function prepareEdit(
  fullPath: string,
  oldStr: string,
  newStr: string,
  workspace: Workspace,
): PrepareEditResult {
  const result = readTextSnapshot(fullPath, workspace);
  if (!result.success) {
    if (oldStr !== "" || result.error.code !== "FILE_NOT_FOUND") return result;
    const parent = path.dirname(fullPath);
    const parentInfo = fs.lstatSync(parent, { throwIfNoEntry: false });
    if (parentInfo && !parentInfo.isDirectory()) {
      return toolFailure("NOT_DIRECTORY", `父路径不是目录：${parent}`);
    }
    return {
      success: true,
      plan: {
        path: fullPath,
        action: "create",
        originalContent: null,
        newContent: newStr,
        missingParent: parentInfo ? undefined : parent,
      },
    };
  }

  const { snapshot } = result;
  if (oldStr === "") {
    return { success: true, plan: { path: fullPath, action: "overwrite", ...snapshot, newContent: newStr } };
  }

  const original = snapshot.originalContent;
  const start = original.indexOf(oldStr);
  if (start === -1) {
    return toolFailure("TEXT_NOT_FOUND", "未找到待替换的文本，请重新读取文件并核对原文。", { path: fullPath });
  }

  return {
    success: true,
    plan: {
      path: fullPath,
      action: "edit",
      ...snapshot,
      newContent: original.slice(0, start) + newStr + original.slice(start + oldStr.length),
    },
  };
}

function applyEdit(plan: EditPlan, workspace: Workspace): ToolResult {
  if (plan.action === "delete") {
    return toolFailure("INVALID_ARGUMENTS", "编辑工具不能执行删除计划");
  }
  const reason = workspace.restriction(plan.path, true);
  if (reason) return toolFailure("PERMISSION_DENIED", reason);
  if (plan.action === "create") {
    if (plan.missingParent) {
      const result = createDirectory(plan.missingParent, workspace);
      if (!result.success) return result;
      const restriction = workspace.restriction(plan.path, true);
      if (restriction) return toolFailure("PERMISSION_DENIED", restriction);
    }
    try {
      fs.writeFileSync(plan.path, plan.newContent, {
        encoding: "utf-8",
        flag: "wx",
      });
    } catch (error) {
      const err = error as NodeJS.ErrnoException;
      if (err.code === "EEXIST") {
        return toolFailure("FILE_EXISTS", "目标文件已存在，无法按创建写入", { path: plan.path });
      }
      throw error;
    }
    return {
      success: true,
      data: { path: plan.path, action: plan.action },
    };
  }

  const descriptor = fs.openSync(plan.path, "r+");
  try {
    if (!matchesSnapshot(descriptor, plan)) {
      return toolFailure("FILE_CHANGED", "目标文件已变化，已取消写入", { path: plan.path });
    }
    const content = Buffer.from(plan.newContent);
    let offset = 0;
    while (offset < content.length) {
      const written = fs.writeSync(descriptor, content, offset, content.length - offset, offset);
      if (written === 0) throw new Error("文件写入中断");
      offset += written;
    }
    fs.ftruncateSync(descriptor, content.length);
  } finally {
    fs.closeSync(descriptor);
  }

  return {
    success: true,
    data: { path: plan.path, action: plan.action },
  };
}
