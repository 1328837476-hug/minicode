import { createRequire } from "node:module";
import { Workspace } from "../security/workspace.js";
import { scriptArgs } from "./node-command.js";
import { isObject } from "./validator.js";

type Check = {
  description: string;
  args: string[];
  script?: string;
};

export type Checks = ReadonlyMap<string, Check>;

function isStringArray(value: unknown): value is string[] {
  return Array.isArray(value) && value.every(item => typeof item === "string" && !item.includes("\0"));
}

// 解析工具配置
export function parseToolConfig(config: unknown, workspace = new Workspace()) {
  if (!isObject(config)) throw new Error("minicode.config.json 必须是对象");
  const { checks = {}, disabledTools = [] } = config;
  if (!isObject(checks) || !isStringArray(disabledTools)) {
    throw new Error("checks 必须是对象，disabledTools 必须是工具名数组");
  }
  const commands = new Map<string, Check>();
  for (const [name, spec] of Object.entries(checks)) {
    if (!/^[a-zA-Z0-9_-]{1,64}$/.test(name) || !isObject(spec)) {
      throw new Error(`检查配置无效：${name}`);
    }
    const { description, script, args = [], preset } = spec;
    if (typeof description !== "string" || !description.trim() || !isStringArray(args)) {
      throw new Error(`检查 ${name} 需要非空说明和有效的参数数组`);
    }
    if (Object.keys(spec).some(key => !["description", "script", "args", "preset"].includes(key))) {
      throw new Error(`检查 ${name} 包含未知配置项`);
    }
    if (preset === "typecheck" && script === undefined && args.length === 0) {
      const compiler = createRequire(import.meta.url).resolve("typescript/bin/tsc");
      commands.set(name, { description, args: [compiler, "--noEmit"] });
    } else if (preset === undefined && typeof script === "string" && script.trim() && !script.includes("\0")) {
      const filename = workspace.resolve(script);
      commands.set(name, { description, script: filename, args: scriptArgs(filename, args) });
    } else {
      throw new Error(`检查 ${name} 需要指定脚本或使用固定的 typecheck 预设`);
    }
  }
  return { commands, disabledTools: new Set(disabledTools) };
}
