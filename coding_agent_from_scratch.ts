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

const deepseekClient = new OpenAI({
  baseURL: "https://api.deepseek.com",
  apiKey: process.env.DEEPSEEK_API_KEY,
});
const MAX_STEPS = 20;
const DEBUG = process.env.MINICODE_DEBUG === "1";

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
7. 遇到权限限制时，停止相关操作并向用户说明。
8. 无法继续解决时，向用户说明已完成的工作和剩余问题。
9. 不要将失败的操作描述为成功。
`;
const YOU_COLOR = "\u001b[94m";
const ASSISTANT_COLOR = "\u001b[93m";
const RESET_COLOR = "\u001b[0m";

type JsonDict = Record<string, unknown>;
type ChatMessage = OpenAI.Chat.ChatCompletionMessageParam;
type ToolResult =
  | { success: true; data: JsonDict }
  | {
      success: false;
      error: { code: string; message: string; details?: JsonDict };
    };

function resolveAbsPath(pathStr: string): string {
  let p = pathStr.replace(/^~(?=$|[/\\])/, process.env.HOME ?? process.env.USERPROFILE ?? "");
  if (!path.isAbsolute(p)) {
    p = path.resolve(process.cwd(), p);
  } else {
    p = path.resolve(p);
  }
  return p;
}

function readFileTool(filename: string): ToolResult {
  const fullPath = resolveAbsPath(filename);
  const content = fs.readFileSync(fullPath, "utf-8");
  return {
    success: true,
    data: {
      file_path: fullPath,
      content,
    },
  };
}

function listFilesTool(dirPath: string): ToolResult {
  const fullPath = resolveAbsPath(dirPath);
  const allFiles: { filename: string; type: string }[] = [];
  for (const item of fs.readdirSync(fullPath, { withFileTypes: true })) {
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

function editFileTool(filePath: string, oldStr: string, newStr: string): ToolResult {
  const fullPath = resolveAbsPath(filePath);
  if (oldStr === "") {
    const existed = fs.existsSync(fullPath);
    fs.writeFileSync(fullPath, newStr, "utf-8");
    return {
      success: true,
      data: {
        path: fullPath,
        action: existed ? "overwritten" : "created_file",
      },
    };
  }
  const original = fs.readFileSync(fullPath, "utf-8");
  if (original.indexOf(oldStr) === -1) {
    return {
      success: false,
      error: {
        code: "TEXT_NOT_FOUND",
        message: "未找到待替换的文本，请重新读取文件并核对原文。",
        details: { path: fullPath },
      },
    };
  }
  const edited = original.replace(oldStr, () => newStr);
  fs.writeFileSync(fullPath, edited, "utf-8");
  return {
    success: true,
    data: {
      path: fullPath,
      action: "edited",
    },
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
  const result = spawnSync(process.execPath, args, {
    timeout: CHECK_TIMEOUT_MS,
    killSignal: "SIGKILL",
    windowsHide: true,
    stdio: ["ignore", "pipe", "pipe"],
    encoding: "utf-8",
    cwd: process.cwd(),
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
  fn: (args: Record<string, string>) => ToolResult;
  description: string;
  parameters: {
    type: "object";
    properties: Record<string, { type: "string"; description?: string }>;
    required: string[];
  };
};

const TOOL_REGISTRY: Record<string, ToolDef> = {
  read_file: {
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
    fn: (args) => editFileTool(args.path, args.old_str, args.new_str),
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
function executeToolCall(name: string, rawArgs: string): ToolResult {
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

  // ⑤ 执行工具；⑥ 异常交给 handleToolError
  try {
    return tool.fn(args);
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
  const response = await deepseekClient.chat.completions.create(request);
  if (DEBUG) console.log(JSON.stringify(response, null, 2));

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
    if (text) console.log(`${ASSISTANT_COLOR}Assistant${RESET_COLOR}: ${text}`);

    if (!calls.length) {
      conversation.push({ role: "assistant", content: text });
      return;
    }

    conversation.push(message);
    // 成功或失败都写回 conversation，模型下一轮自行纠错
    for (const call of calls) {
      const { name, arguments: rawArgs } = call.function;
      const result = executeToolCall(name, rawArgs);
      const status = result.success ? "成功" : `${result.error.code} ${result.error.message}`;
      console.log(`[${step}/${MAX_STEPS}] ${name} → ${status}`);
      if (DEBUG) console.log(result);
      conversation.push({
        role: "tool",
        tool_call_id: call.id,
        content: JSON.stringify(result),
      });
    }
  }
  console.log(`已达到最大执行步数 ${MAX_STEPS}，本轮任务已暂停。`);
}

async function runCodingAgentLoop(): Promise<void> {
  const conversation: ChatMessage[] = [
    {
      role: "system",
      content: SYSTEM_PROMPT + ERROR_RECOVERY_PROMPT,
    },
  ];

  const rl = readline.createInterface({ input, output });

  try {
    while (true) {
      let userMsg: string;
      try {
        userMsg = await rl.question(`${YOU_COLOR}You${RESET_COLOR}: `);
      } catch {
        break;
      }
      if (!userMsg.trim()) continue;
      conversation.push({ role: "user", content: userMsg.trim() });
      try {
        await runAgentTurn(conversation);
      } catch (error) {
        const reason = error instanceof Error ? error.message : String(error);
        console.error(`本轮任务中断，已保留会话：${reason}`);
      }
    }
  } finally {
    rl.close();
  }
}

runCodingAgentLoop();
