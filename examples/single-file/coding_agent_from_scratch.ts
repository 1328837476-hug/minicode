/**
 * TypeScript 翻译版 — 源文件：
 * C:\Users\fink\Desktop\experiment\web\agent\coding_agent_from_scratch.py
 *
 * Claude Code 风格：native function calling + ReAct 循环。
 */
import * as fs from "node:fs";
import * as path from "node:path";
import { createRequire } from "node:module";
import { spawnSync } from "node:child_process";
import * as readline from "node:readline/promises";
import { stdin as input, stdout as output } from "node:process";
import OpenAI from "openai";
import "dotenv/config";
import { logger } from "./logger.js";

const apiKey = process.env.DEEPSEEK_API_KEY?.trim();
if (!apiKey) throw new Error("请在启动目录的 .env 或环境变量中设置 DEEPSEEK_API_KEY。");

const deepseekClient = new OpenAI({
  baseURL: "https://api.deepseek.com",
  apiKey,
  organization: null,
  project: null,
});
const MAX_STEPS = 20;
const WORKSPACE_ROOT = fs.realpathSync.native(process.cwd());
const SYSTEM_PROMPT = `
你是一个代码助手，目标是帮助用户完成代码相关任务。
你可以通过 API 提供的函数调用使用工具（读文件、列目录、编辑文件、白名单验证）。
需要查看或修改代码时再调用工具；纯问答或不需要工具时直接用自然语言回复。
修改代码后，在声称完成前应调用 run_check（如 tsc）验证。
不要用文本格式假装调用工具（例如 "tool: name({...})"）；工具由系统以结构化方式提供。
`;
const ERROR_RECOVERY_PROMPT = `
工具执行结果使用统一的 JSON 格式：
- success 为 true 表示执行成功。
- success 为 false 表示执行失败，error 中包含具体原因。

当工具执行失败时：
1. 分析错误原因，并根据实际情况调整下一步行动。
2. 文件不存在时，检查目录结构和文件路径。
3. 文本替换失败时，重新读取文件并确认原始内容。
4. 类型检查失败时，根据编译器的报错尝试修复代码。
5. 参数错误时，检查工具定义并修正参数。
6. 不要在没有新信息的情况下重复相同的失败操作。
7. 遇到 PERMISSION_DENIED 时，停止相关操作并向用户说明，不要换路径绕过限制。
8. 遇到 USER_DENIED（用户在确认菜单中拒绝）时，不要重试同一操作，向用户说明已取消即可。
9. 无法继续解决时，向用户说明已完成的工作和剩余问题。
10. 不要将失败的操作描述为成功。
`;

type JsonDict = Record<string, unknown>;
type ChatMessage = OpenAI.Chat.ChatCompletionMessageParam;
type ToolResult =
  | { success: true; data: JsonDict }
  | {
      success: false;
      error: { code: string; message: string; details?: JsonDict };
    };
type PermissionDecision =
  | { action: "allow" }
  | { action: "ask"; message: string }
  | { action: "deny"; reason: string };
type EditPlan = {
  path: string;
  newContent: string;
} & (
  | { action: "create"; originalContent: null }
  | { action: "overwrite"; originalContent: string }
  | { action: "edit"; originalContent: string; start: number; length: number }
);

function resolveAbsPath(pathStr: string): string {
  const expanded = pathStr.replace(/^~(?=$|[/\\])/, () => process.env.HOME ?? process.env.USERPROFILE ?? "");
  return path.resolve(WORKSPACE_ROOT, expanded);
}

/** 路径是否落在工作区根目录之内（不含逃逸到父目录 / 其他盘） */
function isInsideWorkspace(fullPath: string): boolean {
  const rel = path.relative(WORKSPACE_ROOT, fullPath);
  return (
    rel !== ".." &&
    !rel.startsWith(".." + path.sep) &&
    !path.isAbsolute(rel)
  );
}

const BLOCKED_DIRECTORIES = new Set([".git", ".ssh", ".aws"]);
const SENSITIVE_FILES = new Set([".env", ".npmrc", "id_rsa", "id_ed25519"]);

/** 工作区内仍禁止访问的敏感目录 / 文件（文件名规则，无法覆盖源码里硬编码的密钥） */
function isSensitivePath(fullPath: string): boolean {
  const rel = path.relative(WORKSPACE_ROOT, fullPath);
  const parts = rel.split(path.sep).map((part) => part.toLowerCase());

  return parts.some((part) =>
    BLOCKED_DIRECTORIES.has(part) ||
    SENSITIVE_FILES.has(part) ||
    (part.startsWith(".env.") && part !== ".env.example") ||
    /\.(pem|key|p12|pfx)$/.test(part)
  );
}

function pathRestriction(fullPath: string, writing: boolean): string | undefined {
  if (!isInsideWorkspace(fullPath)) return "禁止访问工作目录之外的文件";
  if (isSensitivePath(fullPath)) return "禁止访问敏感路径";

  const relative = path.relative(WORKSPACE_ROOT, fullPath);
  if (!relative) return;
  let current = WORKSPACE_ROOT;
  for (const part of relative.split(path.sep)) {
    if (writing && part.toLowerCase() === "node_modules") return "禁止修改项目依赖";
    if (process.platform === "win32" && (
      /:|[. ]$/.test(part) || /^(con|prn|aux|nul|com\d|lpt\d)(\.|$)/i.test(part)
    )) return "不支持该 Windows 路径";

    current = path.join(current, part);
    const info = fs.lstatSync(current, { throwIfNoEntry: false });
    if (!info) break;
    if (info.isSymbolicLink()) return "禁止访问符号链接或目录联接";
    if (!info.isDirectory() && (!info.isFile() || info.nlink > 1)) {
      return "禁止访问特殊文件或多重硬链接文件";
    }
    const actual = fs.realpathSync.native(current);
    if (path.relative(current, actual) !== "" || !isInsideWorkspace(actual) || isSensitivePath(actual)) {
      return "目标实际路径未通过工作区检查";
    }
  }
}

function checkPermission(
  name: string,
  args: Record<string, string>,
  fullPath?: string,
): PermissionDecision {
  if (name === "run_check") {
    if (args.check === "tsc") {
      return { action: "allow" };
    }
    if (args.check !== "run_hello") {
      return { action: "deny", reason: "未授权的检查命令" };
    }
  }

  if (!fullPath) return { action: "deny", reason: "该工具尚未配置权限" };
  const reason = pathRestriction(fullPath, name === "edit_file");
  if (reason) return { action: "deny", reason };

  switch (name) {
    case "run_check":
      return { action: "ask", message: "是否允许运行 hello.ts？脚本拥有当前用户的系统权限。" };
    case "read_file":
    case "list_files":
      return { action: "allow" };
    case "edit_file":
      return {
        action: "ask",
        message: "是否应用以上修改？",
      };
    default:
      return { action: "deny", reason: "该工具尚未配置权限" };
  }
}

async function requestPermission(message: string): Promise<boolean> {
  if (!input.isTTY || !output.isTTY || input.readableEnded || input.destroyed) return false;
  let allow = false;
  logger.permission(message);

  const wasRaw = input.isRaw;
  const wasPaused = input.isPaused();
  let finish: (approved: boolean) => void;
  const choice = new Promise<boolean>((resolve) => { finish = resolve; });
  const cancel = () => finish(false);
  const onData = (chunk: Buffer | string) => {
    const key = chunk.toString();
    if (key === "\x1b[A" || key === "\x1b[B" || key === "\x1bOA" || key === "\x1bOB") {
      allow = !allow;
      logger.selection(allow);
    } else if (key === "\r" || key === "\n") {
      finish(allow);
    } else if (key === "y" || key === "Y") {
      finish(true);
    } else if (key === "n" || key === "N" || key === "\x1b" || key === "\x03" || key === "\x04") {
      cancel();
    }
  };

  try {
    input.setRawMode(true);
    input.on("data", onData);
    input.once("end", cancel);
    input.once("close", cancel);
    input.once("error", cancel);
    input.resume();
    const approved = await choice;
    if (approved !== allow) logger.selection(approved);
    return approved;
  } finally {
    input.off("data", onData);
    input.off("end", cancel);
    input.off("close", cancel);
    input.off("error", cancel);
    if (wasPaused) input.pause();
    if (!input.destroyed) input.setRawMode(wasRaw);
    logger.permissionEnd();
  }
}

function readFileTool(fullPath: string): ToolResult {
  const content = fs.readFileSync(fullPath, "utf-8");
  return {
    success: true,
    data: {
      file_path: fullPath,
      content,
    },
  };
}

function listFilesTool(fullPath: string): ToolResult {
  const allFiles: { filename: string; type: string }[] = [];
  for (const item of fs.readdirSync(fullPath, { withFileTypes: true })) {
    if (isSensitivePath(path.join(fullPath, item.name)) || item.isSymbolicLink()) continue;
    allFiles.push({
      filename: item.name,
      type: item.isFile() ? "file" : "dir",
    });
  }
  return {
    success: true,
    data: {
      path: fullPath,
      files: allFiles,
    },
  };
}

type PrepareEditResult =
  | { success: true; plan: EditPlan }
  | {
      success: false;
      error: { code: string; message: string; details?: JsonDict };
    };

/** 只计算修改计划，不写盘 */
function prepareEdit(
  fullPath: string,
  oldStr: string,
  newStr: string,
): PrepareEditResult {
  if (oldStr === "") {
    const existed = fs.existsSync(fullPath);
    if (existed) {
      const originalContent = fs.readFileSync(fullPath, "utf-8");
      return {
        success: true,
        plan: {
          path: fullPath,
          action: "overwrite",
          originalContent,
          newContent: newStr,
        },
      };
    }
    return {
      success: true,
      plan: {
        path: fullPath,
        action: "create",
        originalContent: null,
        newContent: newStr,
      },
    };
  }

  if (!fs.existsSync(fullPath)) {
    return {
      success: false,
      error: {
        code: "FILE_NOT_FOUND",
        message: `文件不存在：${fullPath}`,
        details: { path: fullPath },
      },
    };
  }

  const original = fs.readFileSync(fullPath, "utf-8");
  const start = original.indexOf(oldStr);
  if (start === -1) {
    return {
      success: false,
      error: {
        code: "TEXT_NOT_FOUND",
        message: "未找到待替换的文本，请重新读取文件并核对原文。",
        details: { path: fullPath },
      },
    };
  }

  return {
    success: true,
    plan: {
      path: fullPath,
      action: "edit",
      start,
      length: oldStr.length,
      originalContent: original,
      newContent: original.slice(0, start) + newStr + original.slice(start + oldStr.length),
    },
  };
}

function previewDiff(plan: EditPlan): void {
  const filename = path.relative(WORKSPACE_ROOT, plan.path);
  if (plan.action !== "edit") {
    logger.diff(plan.action, filename, plan.originalContent, plan.newContent);
    return;
  }
  const original = plan.originalContent;
  const prefix = original.slice(0, plan.start);
  const from = prefix.lastIndexOf("\n") + 1;
  const nextLine = original.indexOf("\n", plan.start + plan.length);
  const to = nextLine < 0 ? original.length : nextLine + 1;
  const before = original.slice(from, to);
  const after = plan.newContent.slice(from, to + plan.newContent.length - original.length);
  logger.diff(plan.action, filename, before, after, prefix.split("\n").length);
}

/** 确认后写入；写入前复查文件是否被外部改过 */
function applyEdit(plan: EditPlan): ToolResult {
  const reason = pathRestriction(plan.path, true);
  if (reason) return { success: false, error: { code: "PERMISSION_DENIED", message: reason } };
  if (plan.action === "create") {
    try {
      fs.writeFileSync(plan.path, plan.newContent, {
        encoding: "utf-8",
        flag: "wx", // 已存在则失败，避免误覆盖
      });
    } catch (error) {
      const err = error as NodeJS.ErrnoException;
      if (err.code === "EEXIST") {
        return {
          success: false,
          error: {
            code: "FILE_EXISTS",
            message: "目标文件已存在，无法按创建写入",
            details: { path: plan.path },
          },
        };
      }
      throw error;
    }
    return {
      success: true,
      data: { path: plan.path, action: plan.action },
    };
  }

  const descriptor = fs.openSync(plan.path, "r+");
  try {
    const current = fs.readFileSync(descriptor);
    if (!current.equals(Buffer.from(plan.originalContent))) {
      return {
        success: false,
        error: {
          code: "FILE_CHANGED",
          message: "文件内容已变化或不是有效的 UTF-8，已取消写入",
          details: { path: plan.path },
        },
      };
    }
    const content = Buffer.from(plan.newContent);
    let offset = 0;
    while (offset < content.length) {
      const written = fs.writeSync(descriptor, content, offset, content.length - offset, offset);
      if (written === 0) throw new Error("文件写入中断");
      offset += written;
    }
    fs.ftruncateSync(descriptor, content.length);
  } finally {
    fs.closeSync(descriptor);
  }

  return {
    success: true,
    data: { path: plan.path, action: plan.action },
  };
}

/** A 方案：只允许表内检查，禁止任意 shell */
const localRequire = createRequire(import.meta.url);
const CHECK_COMMANDS: Record<string, string[]> = {
  tsc: [localRequire.resolve("typescript/bin/tsc"), "--noEmit"],
  run_hello: ["--import", "tsx", "hello.ts"],
};

const CHECK_TIMEOUT_MS = 30_000;
const OUTPUT_LIMIT = 8_000;

function truncateOutput(text: string): string {
  if (text.length <= OUTPUT_LIMIT) return text;
  return text.slice(text.length - OUTPUT_LIMIT);
}

function runCheckTool(check: string): ToolResult {
  if (!Object.hasOwn(CHECK_COMMANDS, check)) {
    return {
      success: false,
      error: {
        code: "UNKNOWN_CHECK",
        message: `未知检查：${check}`,
        details: {
          allowed: Object.keys(CHECK_COMMANDS),
        },
      },
    };
  }

  const args = CHECK_COMMANDS[check];
  const env: NodeJS.ProcessEnv = {};
  for (const key of ["PATH", "SystemRoot", "TEMP", "TMP", "TMPDIR", "LANG"]) {
    if (process.env[key]) env[key] = process.env[key];
  }
  const result = spawnSync(process.execPath, args, {
    env,
    timeout: CHECK_TIMEOUT_MS,
    killSignal: "SIGKILL",
    windowsHide: true,
    stdio: ["ignore", "pipe", "pipe"],
    encoding: "utf-8",
    cwd: WORKSPACE_ROOT,
  });

  const details = {
    check,
    command: `node ${args.join(" ")}`,
    exit_code: result.status,
    stdout: truncateOutput(result.stdout ?? ""),
    stderr: truncateOutput(result.stderr ?? ""),
  };

  // spawnSync 启动成功 ≠ 检查通过；非 0 退出码不会 throw，必须手动判断
  if (result.error) {
    const timedOut = (result.error as NodeJS.ErrnoException).code === "ETIMEDOUT";
    return {
      success: false,
      error: {
        code: timedOut ? "TIMEOUT" : "COMMAND_EXECUTION_ERROR",
        message: timedOut ? `检查 ${check} 超过 ${CHECK_TIMEOUT_MS / 1000} 秒` : result.error.message,
        details,
      },
    };
  }

  if (result.status !== 0) {
    return {
      success: false,
      error: {
        code: "CHECK_FAILED",
        message: `检查 ${check} 未通过`,
        details,
      },
    };
  }

  return {
    success: true,
    data: details,
  };
}

type ToolDef = {
  pathArg?: "filename" | "path";
  description: string;
  parameters: {
    type: "object";
    properties: Record<string, { type: "string"; description?: string }>;
    required: string[];
  };
} & (
  | { fn: (args: Record<string, string>) => ToolResult }
  | { prepare: (args: Record<string, string>) => PrepareEditResult }
);

const TOOL_REGISTRY: Record<string, ToolDef> = {
  read_file: {
    pathArg: "filename",
    fn: (args) => readFileTool(args.filename),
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
  },
  list_files: {
    pathArg: "path",
    fn: (args) => listFilesTool(args.path),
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
  },
  edit_file: {
    pathArg: "path",
    prepare: (args) => prepareEdit(args.path, args.old_str, args.new_str),
    description:
      "Replace the first occurrence of old_str with new_str in file. If old_str is empty, creates/overwrites file with new_str.",
    parameters: {
      type: "object",
      properties: {
        path: {
          type: "string",
          description: "Path to the file to edit (absolute or relative to cwd).",
        },
        old_str: {
          type: "string",
          description:
            "Exact text to replace (first occurrence only). Empty string means create/overwrite the whole file with new_str.",
        },
        new_str: {
          type: "string",
          description: "Replacement text, or full file contents when old_str is empty.",
        },
      },
      required: ["path", "old_str", "new_str"],
    },
  },
  run_check: {
    fn: (args) => runCheckTool(args.check),
    description:
      "Run a whitelisted verification check after editing code. Allowed: tsc (typecheck), run_hello (execute hello.ts).",
    parameters: {
      type: "object",
      properties: {
        check: {
          type: "string",
          description: "Which check to run. One of: tsc, run_hello",
        },
      },
      required: ["check"],
    },
  },
};

function handleToolError(error: unknown): ToolResult {
  const err = error as NodeJS.ErrnoException;
  switch (err?.code) {
    case "ENOENT":
      return {
        success: false,
        error: {
          code: "FILE_NOT_FOUND",
          message: `文件或目录不存在：${err.path}`,
        },
      };
    case "EACCES":
    case "EPERM":
      return {
        success: false,
        error: {
          code: "PERMISSION_DENIED",
          message: `权限不足：${err.path}`,
        },
      };
    case "EISDIR":
      return {
        success: false,
        error: {
          code: "IS_DIRECTORY",
          message: `目标是目录，请用 list_files 查看：${err.path}`,
        },
      };
    case "ENOTDIR":
      return {
        success: false,
        error: {
          code: "NOT_DIRECTORY",
          message: `目标不是目录，请检查路径：${err.path}`,
        },
      };
    default:
      return {
        success: false,
        error: {
          code: "TOOL_EXECUTION_ERROR",
          message:
            error instanceof Error ? error.message : String(error),
        },
      };
  }
}

/**
 * 工具执行器：校验 → 执行 → 统一返回 ToolResult。
 * 任何失败都 return，不向外抛，以便写回 conversation 让模型纠错。
 */
async function executeToolCall(name: string, rawArgs: string, step: number): Promise<ToolResult> {
  // ① 工具是否存在
  if (!Object.hasOwn(TOOL_REGISTRY, name)) {
    return {
      success: false,
      error: {
        code: "UNKNOWN_TOOL",
        message: `工具不存在：${name}`,
        details: { available: Object.keys(TOOL_REGISTRY) },
      },
    };
  }

  const tool = TOOL_REGISTRY[name];

  // ② 解析 JSON（单独处理，不要和文件系统错误混在一起）
  let parsed: unknown;
  try {
    parsed = JSON.parse(rawArgs);
  } catch {
    return {
      success: false,
      error: {
        code: "INVALID_JSON",
        message: "工具参数不是合法的 JSON",
      },
    };
  }

  // ③ 必须是普通对象（排除 null、数组）
  if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) {
    return {
      success: false,
      error: {
        code: "INVALID_ARGUMENTS",
        message: "工具参数必须是对象",
      },
    };
  }

  const fields = parsed as JsonDict;
  const args: Record<string, string> = {};

  // ④ 校验 required：区分「没传」和「传了空字符串 ""」
  for (const key of tool.parameters.required) {
    const value = fields[key];
    if (!Object.hasOwn(fields, key) || typeof value !== "string") {
      return {
        success: false,
        error: {
          code: "INVALID_ARGUMENTS",
          message: `参数 ${key} 缺失或类型错误，应为字符串`,
        },
      };
    }
    args[key] = value;
  }

  // ⑤ 权限检查 → ⑥ 执行；异常交给 handleToolError
  try {
    logger.toolStart(step, MAX_STEPS, name, args);
    let fullPath: string | undefined;
    if (tool.pathArg) {
      fullPath = resolveAbsPath(args[tool.pathArg]);
      args[tool.pathArg] = fullPath;
    } else if (name === "run_check" && args.check === "run_hello") {
      fullPath = resolveAbsPath("hello.ts");
    }

    const permission = checkPermission(name, args, fullPath);

    if (permission.action === "deny") {
      return {
        success: false,
        error: {
          code: "PERMISSION_DENIED",
          message: permission.reason,
        },
      };
    }

    const prepared = "prepare" in tool ? tool.prepare(args) : undefined;
    if (prepared && !prepared.success) return prepared;
    if (permission.action === "ask") {
      if (prepared) previewDiff(prepared.plan);
      const script = name === "run_check" && fullPath ? fs.readFileSync(fullPath) : undefined;
      const approved = await requestPermission(permission.message);
      if (!approved) {
        return {
          success: false,
          error: {
            code: "USER_DENIED",
            message: "未获得用户授权，已取消操作",
          },
        };
      }
      if (prepared) return applyEdit(prepared.plan);
      if (script && fullPath) {
        const reason = pathRestriction(fullPath, false);
        if (reason) return { success: false, error: { code: "PERMISSION_DENIED", message: reason } };
        if (!fs.readFileSync(fullPath).equals(script)) {
          return { success: false, error: { code: "FILE_CHANGED", message: "脚本已变化，请重新确认" } };
        }
      }
    }

    if ("fn" in tool) return tool.fn(args);
    return { success: false, error: { code: "PERMISSION_DENIED", message: "文件写入需要确认" } };
  } catch (error) {
    return handleToolError(error);
  }
}

/** 把 registry 转成 OpenAI/DeepSeek chat.completions 的 tools 参数 */
function buildOpenAITools() {
  return Object.entries(TOOL_REGISTRY).map(([name, tool]) => ({
    type: "function" as const,
    function: {
      name,
      description: tool.description,
      parameters: tool.parameters,
    },
  }));
}

async function executeLlmCall(conversation: ChatMessage[]) {
  const request = {
    messages: conversation,
    model: "deepseek-flash",
    thinking: { type: "enabled" as const },
    reasoning_effort: "high" as const,
    stream: false as const,
    tools: buildOpenAITools(),
    tool_choice: "auto" as const,
  };
  const start = performance.now();
  const response = await deepseekClient.chat.completions.create(request);
  logger.model(response, performance.now() - start);

  const message = response.choices[0]?.message;
  if (!message) throw new Error("模型未返回消息。");
  const calls = message.tool_calls ?? [];
  if (!Array.isArray(calls) || calls.some(call =>
    !call?.id || !call.function?.name || typeof call.function.arguments !== "string"
  )) {
    throw new Error("模型返回的工具调用格式不完整。");
  }
  if (!calls.length && !message.content?.trim() && !message.refusal) {
    throw new Error("模型未返回回答或工具调用。");
  }
  return message;
}

async function runAgentTurn(conversation: ChatMessage[]): Promise<void> {
  for (let step = 1; step <= MAX_STEPS; step++) {
    const message = await executeLlmCall(conversation);
    const calls = message.tool_calls ?? [];
    const text = message.content || message.refusal;
    if (text?.trim()) logger.assistant(text);

    if (!calls.length) {
      conversation.push({ role: "assistant", content: text });
      return;
    }

    conversation.push(message);
    // 成功或失败都写回 conversation；USER_DENIED 后跳过同批剩余工具，但仍补齐 tool 结果
    let skipRemaining = false;
    for (const call of calls) {
      const { name, arguments: rawArgs } = call.function;
      let result: ToolResult;
      if (skipRemaining) {
        result = {
          success: false,
          error: {
            code: "USER_DENIED",
            message: "用户已拒绝先前操作，本步其余工具未执行",
          },
        };
      } else {
        result = await executeToolCall(name, rawArgs, step);
        if (!result.success && result.error.code === "USER_DENIED") {
          skipRemaining = true;
        }
      }
      if (result.success) logger.toolSuccess(result.data);
      else logger.toolError(name, result.error.code, result.error.message);
      conversation.push({
        role: "tool",
        tool_call_id: call.id,
        content: JSON.stringify(result),
      });
    }
    if (skipRemaining) {
      logger.notice("本轮已停止，已执行的操作不会自动撤销。");
      return;
    }
  }
  logger.notice(`已达到最大执行步数 ${MAX_STEPS}，本轮任务已暂停。`);
}

async function runCodingAgentLoop(): Promise<void> {
  const conversation: ChatMessage[] = [
    {
      role: "system",
      content: SYSTEM_PROMPT + ERROR_RECOVERY_PROMPT,
    },
  ];

  while (!input.readableEnded && !input.destroyed) {
    const rl = readline.createInterface({ input, output });
    let userMsg: string;
    try {
      userMsg = await rl.question(logger.userPrompt);
    } catch {
      break;
    } finally {
      rl.close();
    }
    if (!userMsg.trim()) continue;
    conversation.push({ role: "user", content: userMsg.trim() });
    try {
      await runAgentTurn(conversation);
    } catch (error) {
      const reason = error instanceof Error ? error.message : String(error);
      logger.error(`本轮任务中断，已保留会话：${reason}`);
    }
  }
}

runCodingAgentLoop();
