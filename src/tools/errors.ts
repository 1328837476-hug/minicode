import type { ToolFailure } from "./types.js";

export function errorCode(error: unknown): string | number | undefined {
  if (!error || typeof error !== "object" || !("code" in error)) return;
  const { code } = error;
  return typeof code === "string" || typeof code === "number" ? code : undefined;
}

export function toolFailure(code: string, message: string, details?: Record<string, unknown>): ToolFailure {
  return { success: false, error: details ? { code, message, details } : { code, message } };
}

export function cancelled(details?: Record<string, unknown>): ToolFailure {
  return toolFailure("CANCELLED", "本轮任务已取消", details);
}

export function handleToolError(error: unknown, signal?: AbortSignal): ToolFailure {
  if (signal?.aborted || (error instanceof Error && error.name === "AbortError")) return cancelled();
  const err = error as NodeJS.ErrnoException;
  switch (err?.code) {
    case "ENOENT":
      return toolFailure("FILE_NOT_FOUND", `文件或目录不存在：${err.path}`);
    case "EACCES":
    case "EPERM":
      return toolFailure("PERMISSION_DENIED", `权限不足：${err.path}`);
    case "EISDIR":
      return toolFailure("IS_DIRECTORY", `目标是目录，请用 list_files 查看：${err.path}`);
    case "ENOTDIR":
      return toolFailure("NOT_DIRECTORY", `目标不是目录，请检查路径：${err.path}`);
    default:
      return toolFailure("TOOL_EXECUTION_ERROR", error instanceof Error ? error.message : String(error));
  }
}
