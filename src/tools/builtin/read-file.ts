import * as fs from "node:fs";
import type { ToolDef } from "../types.js";

export const readFileTool: ToolDef = {
  pathArg: "filename",
  description: "读取文件原文。可用 start_line 和 end_line 指定从 1 开始、包含两端的行范围。",
  parameters: {
    type: "object",
    properties: {
      filename: { type: "string", description: "文件的绝对路径或工作区相对路径" },
      start_line: { type: "integer", minimum: 1, description: "起始行，从 1 开始，包含该行" },
      end_line: { type: "integer", minimum: 1, description: "结束行，包含该行，省略则读到末尾" },
    },
    required: ["filename"],
  },
  fn({ filename, start_line, end_line }) {
    const start = Number(start_line ?? 1);
    const end = Number(end_line ?? Infinity);
    if (start < 1 || end < start) {
      return { success: false, error: { code: "INVALID_ARGUMENTS", message: "行号必须满足 1 ≤ 起始行 ≤ 结束行" } };
    }

    const content = fs.readFileSync(filename, "utf8");
    if (start_line === undefined && end_line === undefined) {
      return { success: true, data: { file_path: filename, content } };
    }

    let total = 0;
    let from = 0;
    let to = content.length;
    for (let offset = 0; offset < content.length;) {
      total++;
      if (total === start) from = offset;
      const newline = content.indexOf("\n", offset);
      offset = newline < 0 ? content.length : newline + 1;
      if (total === end) to = offset;
    }
    if (start > total) {
      return {
        success: false,
        error: { code: "INVALID_ARGUMENTS", message: `文件共 ${total} 行，起始行超出范围` },
      };
    }

    return {
      success: true,
      data: {
        file_path: filename,
        start_line: start,
        end_line: Math.min(end, total),
        total_lines: total,
        content: content.slice(from, to),
      },
    };
  },
};
