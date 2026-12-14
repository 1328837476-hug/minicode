import * as fs from "node:fs";
import type { ToolDef } from "../types.js";

export const readFileTool: ToolDef = {
  pathArg: "filename",
  description:
    "Read the full contents of a file at the given path. Use when you need to inspect source or config before editing.",
  parameters: {
    type: "object",
    properties: {
      filename: {
        type: "string",
        description: "Path to the file to read (absolute or relative to cwd).",
      },
    },
    required: ["filename"],
  },
  fn(args) {
    const content = fs.readFileSync(args.filename, "utf-8");
    return {
      success: true,
      data: { file_path: args.filename, content },
    };
  },
};
