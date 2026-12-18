import * as fs from "node:fs";
import { Workspace } from "../security/workspace.js";
import { parseToolConfig } from "./checks.js";

export type Project = ReturnType<typeof loadProject>;

export function loadProject(root?: string) {
  const workspace = new Workspace(root);
  const configPath = workspace.resolve("minicode.config.json");
  const info = workspace.inspect(configPath, false);
  if (typeof info === "string") throw new Error(`无法读取工具配置：${info}`);
  const config: unknown = info ? JSON.parse(fs.readFileSync(configPath, "utf8")) : {};
  return { workspace, configPath, hasConfig: !!info, config, ...parseToolConfig(config, workspace) };
}
