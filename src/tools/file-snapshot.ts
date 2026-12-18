import { isUtf8 } from "node:buffer";
import * as fs from "node:fs";
import type { Workspace } from "../security/workspace.js";
import { toolFailure } from "./errors.js";
import type { FileSnapshot, ToolFailure } from "./types.js";

export function readTextSnapshot(path: string, workspace: Workspace): { success: true; snapshot: FileSnapshot } | ToolFailure {
  const reason = workspace.restriction(path, true);
  if (reason) return toolFailure("PERMISSION_DENIED", reason);
  const info = fs.lstatSync(path, { bigint: true, throwIfNoEntry: false });
  if (!info) return toolFailure("FILE_NOT_FOUND", `文件不存在：${path}`, { path });
  if (!info.isFile()) return toolFailure("IS_DIRECTORY", "只能修改或删除单个普通文件");
  const bytes = fs.readFileSync(path);
  if (bytes.includes(0) || !isUtf8(bytes)) {
    return toolFailure("UNSUPPORTED_FILE", "只能修改或删除不含空字节的 UTF-8 文本文件");
  }
  return {
    success: true,
    snapshot: {
      originalContent: bytes.toString("utf8"),
      device: info.dev,
      inode: info.ino,
      changed: info.ctimeNs,
    },
  };
}

export function matchesSnapshot(target: string | number, snapshot: FileSnapshot): boolean {
  const info = typeof target === "number"
    ? fs.fstatSync(target, { bigint: true })
    : fs.lstatSync(target, { bigint: true, throwIfNoEntry: false });
  return !!info?.isFile() && info.nlink === 1n && info.dev === snapshot.device &&
    info.ino === snapshot.inode && info.ctimeNs === snapshot.changed &&
    fs.readFileSync(target).equals(Buffer.from(snapshot.originalContent));
}
