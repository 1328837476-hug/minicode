import * as path from "node:path";
import { fileURLToPath } from "node:url";
import type { requestPermission } from "../cli/confirm.js";
import { Workspace } from "../security/workspace.js";
import { formatCommand, scriptArgs, scriptFingerprint } from "../tools/node-command.js";
import { isObject } from "../tools/validator.js";

/** 解析后的单个 MCP 服务配置（尚未审批、尚未启动） */
export type ServerConfig = {
  id: string;
  args: string[];
  allowedTools: string[];
  timeoutMs: number;
} & (
  | { script: string; preset?: never }
  | { preset: "glossary"; script?: never }
);

/** 用户批准启动后的计划：绝对入口 + 传给 node 的 argv */
export type StartPlan = ServerConfig & {
  workspaceRoot: string;
  entry: string;
  argv: string[];
};

/** 诊断事件：解析/启动过程中的提示，不写入对话历史 */
export type Diagnostic = {
  code: string;
  message: string;
  server?: string;
};

export type Report = (event: Diagnostic) => void;

const ID_RE = /^[a-z][a-z0-9-]{0,23}$/;
const TOOL_NAME_RE = /^[A-Za-z0-9_.-]{1,128}$/;
const SCRIPT_EXT_RE = /\.(js|mjs|cjs|ts|mts|cts)$/i;
const ALLOWED_KEYS = new Set(["enabled", "script", "preset", "args", "allowedTools", "timeoutMs"]);
const glossaryEntry = fileURLToPath(new URL("../../examples/mcp/stdio.ts", import.meta.url));

/**
 * 只解析顶层 mcpServers，不启动进程。
 * raw 是整份 minicode.config.json（或测试里构造的对象）。
 */
export function parseMcpServers(raw: unknown, report: Report): ServerConfig[] {
  if (!isObject(raw) || !Object.hasOwn(raw, "mcpServers")) return [];
  const container = raw.mcpServers;

  if (!isObject(container)) {
    report({
      code: "MCP_CONFIG_INVALID",
      message: "mcpServers 必须是对象",
    });
    return [];
  }

  const entries = Object.entries(container);
  if (entries.length > 4) {
    report({
      code: "MCP_CONFIG_INVALID",
      message: "mcpServers 最多 4 项，已整段停用",
    });
    return [];
  }

  const servers: ServerConfig[] = [];
  for (const [id, spec] of entries) {
    const parsed = parseServer(id, spec);
    if (typeof parsed === "string") report({ code: "MCP_CONFIG_INVALID", message: parsed, server: id });
    else if (parsed) servers.push(parsed);
  }

  return servers;
}

function parseServer(id: string, spec: unknown): ServerConfig | string | undefined {
  if (!ID_RE.test(id)) return "服务 ID 不合法";
  if (!isObject(spec)) return "服务配置必须是对象";
  const unknown = Object.keys(spec).filter(key => !ALLOWED_KEYS.has(key));
  if (unknown.length) return `含未知字段：${unknown.join(", ")}`;
  if (!Object.hasOwn(spec, "enabled") || spec.enabled === false) return;
  if (spec.enabled !== true) return "enabled 必须是布尔值 true/false";

  const { script, preset, args = [], allowedTools, timeoutMs = 15_000 } = spec;
  if (Object.hasOwn(spec, "preset") === Object.hasOwn(spec, "script")) {
    return "须且只能指定 preset 或 script 之一";
  }
  let source: { preset: "glossary" } | { script: string };
  if (Object.hasOwn(spec, "preset")) {
    if (preset !== "glossary") return "未知的随附服务预设";
    source = { preset };
  } else {
    if (typeof script !== "string" || script.includes("\0") || !SCRIPT_EXT_RE.test(script) ||
        path.isAbsolute(script) || path.win32.parse(script).root || /^~([/\\]|$)/.test(script)) {
      return "script 须为工作区相对路径，指向 JS 或 TS 脚本";
    }
    source = { script };
  }

  if (!Array.isArray(args) || args.length > 16) return "args 必须是最多 16 项的字符串数组";
  for (const item of args) {
    if (typeof item !== "string" || item.includes("\0") || Array.from(item).length > 256) {
      return "args 每项须为不超过 256 码点的字符串";
    }
  }

  if (!Array.isArray(allowedTools) || allowedTools.length < 1 || allowedTools.length > 8) {
    return "allowedTools 须为 1～8 个工具原名";
  }
  for (const name of allowedTools) {
    if (typeof name !== "string" || !TOOL_NAME_RE.test(name)) return "allowedTools 含非法原名";
  }
  if (new Set(allowedTools).size !== allowedTools.length) return "allowedTools 不可重复";
  if (typeof timeoutMs !== "number" || !Number.isSafeInteger(timeoutMs) || timeoutMs < 1000 || timeoutMs > 60_000) {
    return "timeoutMs 须为 1000～60000 的安全整数";
  }

  return { id, ...source, args: [...args], allowedTools: [...allowedTools], timeoutMs };
}

/**
 * 启动前审批：核对路径与文件指纹 → 询问用户 → 再核对一次 → 生成 StartPlan。
 * 仅 choice === "once" 放行。AbortError 向上抛出，由启动循环处理。
 */
export async function authorizeStart(
  config: ServerConfig,
  prompt: typeof requestPermission,
  signal: AbortSignal,
  report: Report,
  workspace = new Workspace(),
): Promise<StartPlan | undefined> {
  const entry = config.preset === "glossary" ? glossaryEntry : workspace.resolve(config.script);
  const restriction = () => config.preset ? undefined : workspace.restriction(entry, false);
  const reason = restriction();
  const before = reason ? undefined : scriptFingerprint(entry);
  if (!before) {
    report({
      code: "MCP_CONFIG_INVALID",
      message: reason ?? `入口不存在或不是可用的普通文件：${JSON.stringify(entry)}`,
      server: config.id,
    });
    return undefined;
  }

  const argv = scriptArgs(entry, config.args);
  const message = [
    `是否启动 MCP 服务「${config.id}」？`,
    `工作区：${workspace.root}`,
    `来源：${config.preset ? "minicode 随附的术语表" : "工作区脚本"}`,
    `命令：${formatCommand(argv)}`,
    `允许的工具原名：${config.allowedTools.join(", ")}`,
    "子进程拥有当前用户权限；工具返回内容可能发送给模型。",
  ].join("\n");

  const choice = await prompt(message, false, undefined, signal);
  if (choice !== "once") {
    report({
      code: "MCP_START_DENIED",
      message: "用户未批准启动",
      server: config.id,
    });
    return undefined;
  }

  if (restriction() || before !== scriptFingerprint(entry)) {
    report({
      code: "FILE_CHANGED",
      message: "确认前后入口文件已变化，已跳过",
      server: config.id,
    });
    return undefined;
  }

  return { ...config, workspaceRoot: workspace.root, entry, argv };
}
