import * as fs from "node:fs";
import * as path from "node:path";
import { inspectPath, pathRestriction, WORKSPACE_ROOT } from "../../security/workspace.js";

export async function* walkFiles(
  directory: string,
  matches?: (filename: string) => boolean,
  signal?: AbortSignal,
): AsyncGenerator<{ filename: string; size: number }> {
  if (signal?.aborted) return;
  const parts = path.relative(WORKSPACE_ROOT, directory).toLowerCase().split(path.sep);
  if (parts.includes("node_modules")) return;

  const entries = await fs.promises.readdir(directory, { withFileTypes: true });
  let steps = 0;

  for (const entry of entries) {
    if (signal?.aborted) return;
    if (++steps % 32 === 0) {
      await new Promise<void>(resolve => setImmediate(resolve));
      if (signal?.aborted) return;
    }

    const filename = path.join(directory, entry.name);
    if (entry.isDirectory()) {
      if (entry.name.toLowerCase() === "node_modules" || pathRestriction(filename, false)) {
        continue;
      }
      yield* walkFiles(filename, matches, signal);
    } else if (entry.isFile() && (!matches || matches(filename))) {
      const info = inspectPath(filename, false);
      if (info && typeof info !== "string" && info.isFile()) {
        yield { filename, size: info.size };
      }
    }
  }
}

export function relativeName(root: string, filename: string): string {
  return path.relative(root, filename).replaceAll(path.sep, "/");
}
