import * as fs from "node:fs";
import * as path from "node:path";
import { isSensitivePath } from "../../security/workspace.js";
import type { ToolDef } from "../types.js";

export const listFilesTool: ToolDef = {
  pathArg: "path",
  description: "List the files in a directory at the given path.",
  parameters: {
    type: "object",
    properties: {
      path: {
        type: "string",
        description: "Path to the directory to list files from.",
      },
    },
    required: ["path"],
  },
  fn(args) {
    const files: { filename: string; type: string }[] = [];
    for (const item of fs.readdirSync(args.path, { withFileTypes: true })) {
      if (isSensitivePath(path.join(args.path, item.name)) || item.isSymbolicLink()) continue;
      files.push({
        filename: item.name,
        type: item.isFile() ? "file" : "dir",
      });
    }
    return { success: true, data: { path: args.path, files } };
  },
};
