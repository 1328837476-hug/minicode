import * as fs from "node:fs";
import type { ToolDef } from "../types.js";

export const readFileTool: ToolDef = {
  pathArg: "filename",
  description:
    "读取文件原文。可用 start_line 和 end_line 指定从 1 开始、包含两端的行范围。",
  parameters: {
    type: "object",
    properties: {
      filename: {
        type: "string",
        description: "Path to the file to read (absolute or relative to cwd).",
      },
      start_line: {
        type: "integer",
        minimum: 1,
        description: "起始行，从 1 开始，包含该行",
      },
      end_line: {
        type: "integer",
        minimum: 1,
        description: "结束行，包含该行；省略则读到文件末尾",
      },
    },
    required: ["filename"],
  },
  fn(args) {
    const start = Number(args.start_line ?? 1);
    const end = args.end_line === undefined ? undefined : Number(args.end_line);
    if (start < 1 || (end !== undefined && end < start)) {
      return {
        success: false,
        error: {
          code: "INVALID_ARGUMENTS",
          message: "行号必须满足 1 ≤ 起始行 ≤ 结束行",
        },
      };
    }

    const content = fs.readFileSync(args.filename, "utf-8");

    // 未指定行号：保持全文行为，不改 content，方便 edit_file 精确匹配
    if (args.start_line === undefined && end === undefined) {
      return {
        success: true,
        data: { file_path: args.filename, content },
      };
    }

    // 按行切分但保留每行自带的换行（含 \r\n），避免污染原文
    const lines = content.match(/[^\n]*\n|[^\n]+$/g) ?? [];
    const last = Math.min(end ?? lines.length, lines.length);
    if (start > last) {
      return {
        success: false,
        error: {
          code: "INVALID_ARGUMENTS",
          message: `文件共 ${lines.length} 行，起始行超出范围`,
        },
      };
    }

    return {
      success: true,
      data: {
        file_path: args.filename,
        start_line: start,
        end_line: last,
        total_lines: lines.length,
        content: lines.slice(start - 1, last).join(""),
      },
    };
  },
};
