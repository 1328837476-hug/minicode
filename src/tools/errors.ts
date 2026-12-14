import type { ToolResult } from "./types.js";

export function handleToolError(error: unknown): ToolResult {
  const err = error as NodeJS.ErrnoException;
  switch (err?.code) {
    case "ENOENT":
      return {
        success: false,
        error: {
          code: "FILE_NOT_FOUND",
          message: `文件或目录不存在：${err.path}`,
        },
      };
    case "EACCES":
    case "EPERM":
      return {
        success: false,
        error: {
          code: "PERMISSION_DENIED",
          message: `权限不足：${err.path}`,
        },
      };
    case "EISDIR":
      return {
        success: false,
        error: {
          code: "IS_DIRECTORY",
          message: `目标是目录，请用 list_files 查看：${err.path}`,
        },
      };
    case "ENOTDIR":
      return {
        success: false,
        error: {
          code: "NOT_DIRECTORY",
          message: `目标不是目录，请检查路径：${err.path}`,
        },
      };
    default:
      return {
        success: false,
        error: {
          code: "TOOL_EXECUTION_ERROR",
          message: error instanceof Error ? error.message : String(error),
        },
      };
  }
}
