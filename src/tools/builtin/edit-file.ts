import * as fs from "node:fs";
import * as path from "node:path";
import { pathRestriction } from "../../security/workspace.js";
import { createDirectory } from "./create-directory.js";
import type { EditPlan, PrepareEditResult, ToolDef, ToolResult } from "../types.js";

export const editFileTool: ToolDef = {
  pathArg: "path",
  description:
    "替换文件中第一个匹配的文本。old_str 为空时新建或覆盖文件，启用目录创建时会同时补齐缺少的父目录。",
  parameters: {
    type: "object",
    properties: {
      path: {
        type: "string",
        description: "Path to the file to edit (absolute or relative to cwd).",
      },
      old_str: {
        type: "string",
        description:
          "Exact text to replace (first occurrence only). Empty string means create/overwrite the whole file with new_str.",
      },
      new_str: {
        type: "string",
        description: "Replacement text, or full file contents when old_str is empty.",
      },
    },
    required: ["path", "old_str", "new_str"],
  },
  prepare: (args) => prepareEdit(args.path, args.old_str, args.new_str),
  apply: applyEdit,
};

function prepareEdit(
  fullPath: string,
  oldStr: string,
  newStr: string,
): PrepareEditResult {
  if (oldStr === "") {
    if (fs.existsSync(fullPath)) {
      const originalContent = fs.readFileSync(fullPath, "utf-8");
      return {
        success: true,
        plan: {
          path: fullPath,
          action: "overwrite",
          originalContent,
          newContent: newStr,
        },
      };
    }
    const parent = path.dirname(fullPath);
    const parentInfo = fs.lstatSync(parent, { throwIfNoEntry: false });
    if (parentInfo && !parentInfo.isDirectory()) {
      return { success: false, error: { code: "NOT_DIRECTORY", message: `父路径不是目录：${parent}` } };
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

  if (!fs.existsSync(fullPath)) {
    return {
      success: false,
      error: {
        code: "FILE_NOT_FOUND",
        message: `文件不存在：${fullPath}`,
        details: { path: fullPath },
      },
    };
  }

  const original = fs.readFileSync(fullPath, "utf-8");
  const start = original.indexOf(oldStr);
  if (start === -1) {
    return {
      success: false,
      error: {
        code: "TEXT_NOT_FOUND",
        message: "未找到待替换的文本，请重新读取文件并核对原文。",
        details: { path: fullPath },
      },
    };
  }

  return {
    success: true,
    plan: {
      path: fullPath,
      action: "edit",
      start,
      length: oldStr.length,
      originalContent: original,
      newContent: original.slice(0, start) + newStr + original.slice(start + oldStr.length),
    },
  };
}

function applyEdit(plan: EditPlan): ToolResult {
  if (plan.action === "delete") {
    return { success: false, error: { code: "INVALID_ARGUMENTS", message: "编辑工具不能执行删除计划" } };
  }
  const reason = pathRestriction(plan.path, true);
  if (reason) return { success: false, error: { code: "PERMISSION_DENIED", message: reason } };
  if (plan.action === "create") {
    if (plan.missingParent) {
      const result = createDirectory(plan.missingParent);
      if (!result.success) return result;
      const restriction = pathRestriction(plan.path, true);
      if (restriction) return { success: false, error: { code: "PERMISSION_DENIED", message: restriction } };
    }
    try {
      fs.writeFileSync(plan.path, plan.newContent, {
        encoding: "utf-8",
        flag: "wx",
      });
    } catch (error) {
      const err = error as NodeJS.ErrnoException;
      if (err.code === "EEXIST") {
        return {
          success: false,
          error: {
            code: "FILE_EXISTS",
            message: "目标文件已存在，无法按创建写入",
            details: { path: plan.path },
          },
        };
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
    const current = fs.readFileSync(descriptor);
    if (!current.equals(Buffer.from(plan.originalContent))) {
      return {
        success: false,
        error: {
          code: "FILE_CHANGED",
          message: "文件内容已变化或不是有效的 UTF-8，已取消写入",
          details: { path: plan.path },
        },
      };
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
