import { pathRestriction } from "./workspace.js";

type PermissionDecision =
  | { action: "allow" }
  | { action: "ask"; message: string }
  | { action: "deny"; reason: string };

export function checkPermission(
  name: string,
  args: Record<string, string>,
  fullPath?: string,
): PermissionDecision {
  if (name === "run_check") {
    if (args.check === "tsc") {
      return { action: "allow" };
    }
    if (args.check !== "run_hello") {
      return { action: "deny", reason: "未授权的检查命令" };
    }
  }

  if (!fullPath) return { action: "deny", reason: "该工具尚未配置权限" };
  const reason = pathRestriction(fullPath, name === "edit_file");
  if (reason) return { action: "deny", reason };

  switch (name) {
    case "run_check":
      return { action: "ask", message: "是否允许运行 hello.ts？脚本拥有当前用户的系统权限。" };
    case "read_file":
    case "list_files":
      return { action: "allow" };
    case "edit_file":
      return { action: "ask", message: "是否应用以上修改？" };
    default:
      return { action: "deny", reason: "该工具尚未配置权限" };
  }
}
