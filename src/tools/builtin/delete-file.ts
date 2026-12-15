import * as fs from "node:fs";
import { pathRestriction } from "../../security/workspace.js";
import { toolFailure } from "../errors.js";
import { matchesSnapshot, readTextSnapshot } from "../file-snapshot.js";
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
    const result = readTextSnapshot(path);
    if (!result.success) return result;
    return {
      success: true,
      plan: { action: "delete", path, ...result.snapshot, newContent: "" },
    };
  },
  apply(plan) {
    if (plan.action !== "delete") {
      return toolFailure("INVALID_ARGUMENTS", "缺少删除计划");
    }
    const reason = pathRestriction(plan.path, true);
    if (reason) return toolFailure("PERMISSION_DENIED", reason);
    if (!matchesSnapshot(plan.path, plan)) {
      return toolFailure("FILE_CHANGED", "目标文件已变化，已取消删除");
    }
    fs.unlinkSync(plan.path);
    return { success: true, data: { path: plan.path, action: "delete" } };
  },
};
