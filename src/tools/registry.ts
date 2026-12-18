import { createDirectoryTool } from "./builtin/create-directory.js";
import { deleteFileTool } from "./builtin/delete-file.js";
import { editFileTool } from "./builtin/edit-file.js";
import { globTool } from "./builtin/glob.js";
import { grepTool } from "./builtin/grep.js";
import { listFilesTool } from "./builtin/list-files.js";
import { readFileTool } from "./builtin/read-file.js";
import { createRunCheckTool } from "./builtin/run-check.js";
import type { Project } from "./project-config.js";
import type { ToolDef } from "./types.js";

export function createBuiltins({ commands, disabledTools }: Project) {
  const tools = new Map<string, ToolDef>();
  function register(name: string, tool: ToolDef) {
    if (disabledTools.has(name)) return;
    tools.set(name, { ...tool, parameters: structuredClone(tool.parameters) });
  }
  register("read_file", readFileTool);
  register("list_files", listFilesTool);
  register("create_directory", createDirectoryTool);
  register("edit_file", editFileTool);
  register("delete_file", deleteFileTool);
  if (commands.size) register("run_check", createRunCheckTool(commands));
  register("glob", globTool);
  register("grep", grepTool);
  return tools;
}
