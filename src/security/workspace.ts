import * as fs from "node:fs";
import * as path from "node:path";

export const WORKSPACE_ROOT = fs.realpathSync.native(process.cwd());
const BLOCKED_DIRECTORIES = new Set([".git", ".ssh", ".aws"]);
const SENSITIVE_FILES = new Set([".env", ".npmrc", "id_rsa", "id_ed25519"]);

export function resolveAbsPath(pathStr: string): string {
  const expanded = pathStr.replace(/^~(?=$|[/\\])/, () => process.env.HOME ?? process.env.USERPROFILE ?? "");
  return path.resolve(WORKSPACE_ROOT, expanded);
}

function isInsideWorkspace(fullPath: string): boolean {
  const rel = path.relative(WORKSPACE_ROOT, fullPath);
  return (
    rel !== ".." &&
    !rel.startsWith(".." + path.sep) &&
    !path.isAbsolute(rel)
  );
}

export function isSensitivePath(fullPath: string): boolean {
  const rel = path.relative(WORKSPACE_ROOT, fullPath);
  const parts = rel.split(path.sep).map((part) => part.toLowerCase());

  return parts.some((part) =>
    BLOCKED_DIRECTORIES.has(part) ||
    SENSITIVE_FILES.has(part) ||
    (part.startsWith(".env.") && part !== ".env.example") ||
    /\.(pem|key|p12|pfx)$/.test(part)
  );
}

export function pathRestriction(fullPath: string, writing: boolean): string | undefined {
  if (!isInsideWorkspace(fullPath)) return "禁止访问工作目录之外的文件";
  if (isSensitivePath(fullPath)) return "禁止访问敏感路径";

  const relative = path.relative(WORKSPACE_ROOT, fullPath);
  if (!relative) return;
  let current = WORKSPACE_ROOT;
  for (const part of relative.split(path.sep)) {
    if (writing && part.toLowerCase() === "node_modules") return "禁止修改项目依赖";
    if (process.platform === "win32" && (
      /:|[. ]$/.test(part) || /^(con|prn|aux|nul|com\d|lpt\d)(\.|$)/i.test(part)
    )) return "不支持该 Windows 路径";

    current = path.join(current, part);
    const info = fs.lstatSync(current, { throwIfNoEntry: false });
    if (!info) break;
    if (info.isSymbolicLink()) return "禁止访问符号链接或目录联接";
    if (!info.isDirectory() && (!info.isFile() || info.nlink > 1)) {
      return "禁止访问特殊文件或多重硬链接文件";
    }
    const actual = fs.realpathSync.native(current);
    if (path.relative(current, actual) !== "" || !isInsideWorkspace(actual) || isSensitivePath(actual)) {
      return "目标实际路径未通过工作区检查";
    }
  }
}
