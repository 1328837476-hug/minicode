import { createHash } from "node:crypto";
import * as fs from "node:fs";
import * as path from "node:path";

export function scriptFingerprint(entry: string): string | undefined {
  const info = fs.lstatSync(entry, { bigint: true, throwIfNoEntry: false });
  if (!info?.isFile() || info.nlink !== 1n || path.relative(entry, fs.realpathSync.native(entry)) !== "") return;
  const digest = createHash("sha256").update(fs.readFileSync(entry)).digest("hex");
  return `${info.dev}:${info.ino}:${info.ctimeNs}:${digest}`;
}

export function scriptArgs(entry: string, args: string[]): string[] {
  const loader = /\.[cm]?tsx?$/i.test(entry) ? ["--import", import.meta.resolve("tsx")] : [];
  return [...loader, entry, ...args];
}

export function formatCommand(args: string[]): string {
  return ["node", ...args.map(arg => JSON.stringify(arg))].join(" ");
}
