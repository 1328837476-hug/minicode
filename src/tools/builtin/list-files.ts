import * as fs from "node:fs";
import * as path from "node:path";
import type { ToolDef } from "../types.js";

export const listFilesTool: ToolDef = {
  pathArg: "path",
  description: "列出工作区指定目录下的文件和子目录。",
  parameters: {
    type: "object",
    properties: {
      path: {
        type: "string",
        description: "要列出的目录路径，工作区根目录传 .",
      },
    },
    required: ["path"],
  },
  fn(args, { workspace }) {
    const files: { filename: string; type: string }[] = [];
    for (const item of fs.readdirSync(args.path, { withFileTypes: true })) {
      if (workspace.isSensitive(path.join(args.path, item.name)) || item.isSymbolicLink()) continue;
      files.push({
        filename: item.name,
        type: item.isFile() ? "file" : "dir",
      });
    }
    return { success: true, data: { path: args.path, files } };
  },
};
