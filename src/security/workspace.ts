import * as fs from "node:fs";
import * as path from "node:path";
import { checkPathParts, isSensitivePathname } from "./path-policy.js";

export class Workspace {
  readonly root: string;

  constructor(root = process.cwd()) {
    this.root = fs.realpathSync.native(root);
  }

  resolve(input: string): string {
    const expanded = input.replace(/^~(?=$|[/\\])/, () => process.env.HOME ?? process.env.USERPROFILE ?? "");
    return path.resolve(this.root, expanded);
  }

  private contains(fullPath: string): boolean {
    const relative = path.relative(this.root, fullPath);
    return relative !== ".." && !relative.startsWith(".." + path.sep) && !path.isAbsolute(relative);
  }

  isSensitive(fullPath: string): boolean {
    return isSensitivePathname(path.relative(this.root, fullPath));
  }

  restriction(fullPath: string, writing: boolean): string | undefined {
    const result = this.inspect(fullPath, writing);
    return typeof result === "string" ? result : undefined;
  }

  inspect(fullPath: string, writing: boolean): fs.Stats | string | undefined {
    if (!this.contains(fullPath)) return "禁止访问工作目录之外的文件";
    const relative = path.relative(this.root, fullPath);
    if (!relative) return;
    const reason = checkPathParts(relative, writing);
    if (reason) return reason;
    let current = this.root;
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
          (path.relative(current, actual) !== "" || !this.contains(actual) || this.isSensitive(actual))) {
        return "目标实际路径未通过工作区检查";
      }
      if (current === fullPath) return info;
    }
  }
}
