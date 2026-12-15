import { isUtf8 } from "node:buffer";
import * as fs from "node:fs";
import { WORKSPACE_ROOT } from "../../security/workspace.js";
import { cancelled, toolFailure } from "../errors.js";
import { relativeName, walkFiles } from "../search/walk-files.js";
import type { ToolDef } from "../types.js";

type Match = { file: string; line: number; content: string; clipped: boolean };

export const grepTool: ToolDef = {
  pathArg: "path",
  description: "在目录中逐行查找区分大小写的普通文本，返回文件、行号和片段。最多 50 条。",
  parameters: {
    type: "object",
    properties: {
      path: { type: "string", description: "搜索目录，从项目根目录搜索时传 ." },
      pattern: { type: "string", description: "单行普通文本，如 checkPermission" },
    },
    required: ["path", "pattern"],
  },
  async fn({ path: directory, pattern }, ctx) {
    if (!pattern || /[\r\n]/.test(pattern) || pattern.length > 160) {
      return toolFailure("INVALID_ARGUMENTS", "请输入 1 到 160 个字符的单行文本");
    }

    const needle = Buffer.from(pattern);
    const matches: Match[] = [];
    let skipped = 0;
    for await (const { filename, size } of walkFiles(directory, undefined, ctx?.signal)) {
      if (ctx?.signal?.aborted) return cancelled();
      if (size > 1024 * 1024) {
        skipped++;
        continue;
      }
      const bytes = await fs.promises.readFile(filename, { signal: ctx?.signal });
      ctx?.signal?.throwIfAborted();
      if (bytes.includes(0) || !isUtf8(bytes)) {
        skipped++;
        continue;
      }

      if (!bytes.includes(needle)) continue;
      const text = bytes.toString("utf8");
      let hit = text.indexOf(pattern);
      if (hit < 0) continue;
      const file = relativeName(WORKSPACE_ROOT, filename);
      let start = 0;
      for (let line = 1; hit >= 0; line++) {
        const newline = text.indexOf("\n", start);
        const next = newline < 0 ? text.length : newline + 1;
        if (hit < next) {
          if (matches.length === 50) return { success: true, data: { matches, truncated: true, skipped } };
          const end = newline < 0 ? text.length : newline - Number(text[newline - 1] === "\r");
          const from = Math.max(start, hit - 40);
          const content = text.slice(from, Math.min(end, from + 240));
          matches.push({ file, line, content, clipped: from > start || from + 240 < end });
          hit = text.indexOf(pattern, next);
        }
        start = next;
      }
    }

    if (ctx?.signal?.aborted) return cancelled();
    return { success: true, data: { matches, truncated: false, skipped } };
  },
};
