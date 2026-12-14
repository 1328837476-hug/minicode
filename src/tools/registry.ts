import { editFileTool } from "./builtin/edit-file.js";
import { listFilesTool } from "./builtin/list-files.js";
import { readFileTool } from "./builtin/read-file.js";
import { runCheckTool } from "./builtin/run-check.js";
import type { ToolDef } from "./types.js";

export const TOOL_REGISTRY: Record<string, ToolDef> = {
  read_file: readFileTool,
  list_files: listFilesTool,
  edit_file: editFileTool,
  run_check: runCheckTool,
};
