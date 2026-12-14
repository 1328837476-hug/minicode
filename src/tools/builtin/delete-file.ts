import * as fs from "node:fs";
import { isUtf8 } from "node:buffer";
import { pathRestriction } from "../../security/workspace.js";
import type { ToolDef } from "../types.js";

export const deleteFileTool: ToolDef = {
  pathArg: "path",
  description: "仅在用户明确要求时删除单个普通文本文件。需要预览和确认，不能删除目录。",
  parameters: {
    type: "object",
    properties: { path: { type: "string", description: "要删除的工作区文件路径" } },
    required: ["path"],
  },
  prepare({ path }) {
    const reason = pathRestriction(path, true);
    if (reason) return { success: false, error: { code: "PERMISSION_DENIED", message: reason } };
    const info = fs.lstatSync(path, { bigint: true });
    if (!info.isFile()) {
      return { success: false, error: { code: "IS_DIRECTORY", message: "只能删除单个普通文件" } };
    }
    const bytes = fs.readFileSync(path);
    if (bytes.includes(0) || !isUtf8(bytes)) {
      return { success: false, error: { code: "UNSUPPORTED_FILE", message: "只能预览和删除 UTF-8 文本文件" } };
    }
    return {
      success: true,
      plan: {
        action: "delete", path, originalContent: bytes.toString("utf8"), newContent: "",
        device: info.dev, inode: info.ino, changed: info.ctimeNs,
      },
    };
  },
  apply(plan) {
    if (plan.action !== "delete") {
      return { success: false, error: { code: "INVALID_ARGUMENTS", message: "缺少删除计划" } };
    }
    const reason = pathRestriction(plan.path, true);
    if (reason) return { success: false, error: { code: "PERMISSION_DENIED", message: reason } };
    const current = fs.lstatSync(plan.path, { bigint: true, throwIfNoEntry: false });
    if (!current?.isFile() || current.dev !== plan.device || current.ino !== plan.inode ||
        current.ctimeNs !== plan.changed || !fs.readFileSync(plan.path).equals(Buffer.from(plan.originalContent))) {
      return { success: false, error: { code: "FILE_CHANGED", message: "目标文件已变化，已取消删除" } };
    }
    fs.unlinkSync(plan.path);
    return { success: true, data: { path: plan.path, action: "delete" } };
  },
};
