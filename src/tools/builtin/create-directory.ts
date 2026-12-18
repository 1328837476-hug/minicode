import * as fs from "node:fs";
import type { Workspace } from "../../security/workspace.js";
import type { ToolDef, ToolResult } from "../types.js";

export const createDirectoryTool: ToolDef = {
  pathArg: "path",
  description: "在当前工作区创建目录，自动补齐缺少的父目录。已有目录保持不变。",
  parameters: {
    type: "object",
    properties: {
      path: { type: "string", description: "相对工作区根目录的目录路径，例如 src/components" },
    },
    required: ["path"],
  },
  fn: (args, { workspace }) => createDirectory(args.path, workspace),
};

export function existingDirectory(directory: string): ToolResult | undefined {
  const info = fs.lstatSync(directory, { throwIfNoEntry: false });
  if (!info) return;
  if (!info.isDirectory()) {
    return { success: false, error: { code: "NOT_DIRECTORY", message: `该路径已被文件占用：${directory}` } };
  }
  return { success: true, data: { action: "directory_exists", path: directory } };
}

export function createDirectory(directory: string, workspace: Workspace): ToolResult {
  const reason = workspace.restriction(directory, true);
  if (reason) return { success: false, error: { code: "PERMISSION_DENIED", message: reason } };
  const existing = existingDirectory(directory);
  if (existing) return existing;
  fs.mkdirSync(directory, { recursive: true });
  return { success: true, data: { action: "create_directory", path: directory } };
}
