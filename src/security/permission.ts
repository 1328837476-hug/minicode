import { formatCommand } from "../tools/node-command.js";
import type { Project } from "../tools/project-config.js";

type PermissionDecision =
  | { action: "allow" }
  | { action: "ask"; message: string; script?: string }
  | { action: "deny"; reason: string };

export function checkPermission(
  { workspace, commands }: Project,
  name: string,
  args: Record<string, string>,
  fullPath?: string,
): PermissionDecision {
  if (name === "run_check") {
    const command = commands.get(args.check);
    if (!command) return { action: "deny", reason: "未授权的检查命令" };
    if (!command.script) return { action: "allow" };
    const reason = workspace.restriction(command.script, false);
    if (reason) return { action: "deny", reason };
    return {
      action: "ask",
      script: command.script,
      message: `是否允许运行 ${formatCommand(command.args)}？脚本拥有当前用户的系统权限。`,
    };
  }

  if (!fullPath) return { action: "deny", reason: "该工具尚未配置权限" };
  const writing = name === "edit_file" || name === "delete_file" || name === "create_directory";
  const reason = workspace.restriction(fullPath, writing);
  if (reason) return { action: "deny", reason };

  switch (name) {
    case "read_file":
    case "list_files":
    case "glob":
    case "grep":
      return { action: "allow" };
    case "edit_file":
      return { action: "ask", message: "是否应用以上修改？" };
    case "create_directory":
      return { action: "ask", message: `是否创建目录 ${JSON.stringify(fullPath)} 并补齐缺少的父目录？` };
    case "delete_file":
      return { action: "ask", message: "是否永久删除上述文件？此操作不会移入回收站。" };
    default:
      return { action: "deny", reason: "该工具尚未配置权限" };
  }
}
