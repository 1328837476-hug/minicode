import * as fs from "node:fs";
import * as path from "node:path";
import { homedir } from "node:os";
import { checkPathParts } from "../security/path-policy.js";

export function openWorkspace(args: string[], configured = process.env.MINICODE_WORKSPACE): string {
  let directory = configured;
  if (args.length === 2 && args[0] === "--workspace") directory = args[1];
  else if (args.length === 1 && args[0].startsWith("--workspace=")) directory = args[0].slice(12);
  else if (args.length) throw new Error('用法：npm start -- --workspace "项目目录"');
  if (directory === undefined) return fs.realpathSync.native(process.cwd());
  if (!directory.trim()) throw new Error("工作区路径不能为空");

  const root = path.resolve(directory.replace(/^~(?=$|[/\\])/, homedir));
  const relative = path.relative(path.parse(root).root, root);
  const reason = checkPathParts(relative, true);
  if (reason) throw new Error(`无法打开工作区：${reason}`);
  let current = path.parse(root).root;
  for (const part of relative.split(path.sep)) {
    current = path.join(current, part);
    const info = fs.lstatSync(current, { throwIfNoEntry: false });
    if (!info) break;
    if (info.isSymbolicLink()) throw new Error(`工作区路径包含符号链接或目录联接：${current}`);
    if (!info.isDirectory()) throw new Error(`工作区路径不是目录：${current}`);
  }
  fs.mkdirSync(root, { recursive: true });
  return fs.realpathSync.native(root);
}
