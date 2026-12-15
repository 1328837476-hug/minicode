import * as path from "node:path";
import { WORKSPACE_ROOT } from "../../security/workspace.js";
import { cancelled, toolFailure } from "../errors.js";
import { relativeName, walkFiles } from "../search/walk-files.js";
import type { ToolDef } from "../types.js";

export const globTool: ToolDef = {
  pathArg: "path",
  description: "按相对搜索目录的模式查找文件，返回工作区相对路径。最多 100 个。",
  parameters: {
    type: "object",
    properties: {
      path: { type: "string", description: "搜索目录，从项目根目录搜索时传 ." },
      pattern: { type: "string", description: "用 / 分隔目录，例如 **/*.ts" },
    },
    required: ["path", "pattern"],
  },
  async fn({ path: directory, pattern }, ctx) {
    if (!pattern.trim() || pattern.length > 200 || /[\\{}()[\]!]/.test(pattern) ||
        pattern.startsWith("/") || pattern.split("/").includes("..")) {
      return toolFailure("INVALID_ARGUMENTS", "请使用相对目录的简单匹配模式，如 **/*.ts");
    }

    const files: string[] = [];
    const matches = (filename: string) =>
      path.posix.matchesGlob(relativeName(directory, filename), pattern);
    for await (const { filename } of walkFiles(directory, matches, ctx?.signal)) {
      if (ctx?.signal?.aborted) return cancelled();
      if (files.length === 100) return { success: true, data: { files, truncated: true } };
      files.push(relativeName(WORKSPACE_ROOT, filename));
    }
    if (ctx?.signal?.aborted) return cancelled();
    return { success: true, data: { files, truncated: false } };
  },
};
