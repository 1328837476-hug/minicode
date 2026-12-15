import * as fs from "node:fs";
import * as path from "node:path";
import { checkPathParts, isSensitivePathname } from "./path-policy.js";

export const WORKSPACE_ROOT = fs.realpathSync.native(process.cwd());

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
  return isSensitivePathname(path.relative(WORKSPACE_ROOT, fullPath));
}

export function pathRestriction(fullPath: string, writing: boolean): string | undefined {
  const result = inspectPath(fullPath, writing);
  return typeof result === "string" ? result : undefined;
}

export function inspectPath(fullPath: string, writing: boolean): fs.Stats | string | undefined {
  if (!isInsideWorkspace(fullPath)) return "禁止访问工作目录之外的文件";
  const relative = path.relative(WORKSPACE_ROOT, fullPath);
  if (!relative) return;
  const reason = checkPathParts(relative, writing);
  if (reason) return reason;
  let current = WORKSPACE_ROOT;
  for (const part of relative.split(path.sep)) {
    current = path.join(current, part);
    const info = fs.lstatSync(current, { throwIfNoEntry: false });
    if (!info) break;
    if (info.isSymbolicLink()) return "禁止访问符号链接或目录联接";
    if (!info.isDirectory() && (!info.isFile() || info.nlink > 1)) {
      return "禁止访问特殊文件或多重硬链接文件";
    }
    const actual = fs.realpathSync.native(current);
    if (actual !== current &&
        (path.relative(current, actual) !== "" || !isInsideWorkspace(actual) || isSensitivePath(actual))) {
      return "目标实际路径未通过工作区检查";
    }
    if (current === fullPath) return info;
  }
}
