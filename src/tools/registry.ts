import { createDirectoryTool } from "./builtin/create-directory.js";
import { deleteFileTool } from "./builtin/delete-file.js";
import { editFileTool } from "./builtin/edit-file.js";
import { globTool } from "./builtin/glob.js";
import { grepTool } from "./builtin/grep.js";
import { listFilesTool } from "./builtin/list-files.js";
import { readFileTool } from "./builtin/read-file.js";
import { runCheckTool } from "./builtin/run-check.js";
import { checks, disabledTools } from "./checks.js";
import type { ToolDef } from "./types.js";

export const TOOL_REGISTRY: Record<string, ToolDef> = {
  read_file: readFileTool,
  list_files: listFilesTool,
  create_directory: createDirectoryTool,
  edit_file: editFileTool,
  delete_file: deleteFileTool,
  run_check: runCheckTool,
  glob: globTool,
  grep: grepTool,
};

export function unregisterTool(name: string): boolean {
  if (!Object.hasOwn(TOOL_REGISTRY, name)) return false;
  return delete TOOL_REGISTRY[name];
}

if (!checks.size) unregisterTool("run_check");
for (const name of disabledTools) unregisterTool(name);
