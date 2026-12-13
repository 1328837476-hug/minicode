/**
 * TypeScript 翻译版 — 源文件：
 * C:\Users\fink\Desktop\experiment\web\agent\coding_agent_from_scratch.py
 *
 * Claude Code 风格：native function calling + ReAct 循环。
 */
import * as fs from "node:fs";
import * as path from "node:path";
import { spawnSync } from "node:child_process";
import * as readline from "node:readline/promises";
import { stdin as input, stdout as output } from "node:process";
import OpenAI from "openai";
import "dotenv/config";

const deepseekClient = new OpenAI({
  baseURL: "https://api.deepseek.com",
  apiKey: process.env.DEEPSEEK_API_KEY,
});

const SYSTEM_PROMPT = `
你是一个代码助手，目标是帮助用户完成代码相关任务。
你可以通过 API 提供的函数调用使用工具（读文件、列目录、编辑文件、白名单验证）。
需要查看或修改代码时再调用工具；纯问答或不需要工具时直接用自然语言回复。
修改代码后，在声称完成前应调用 run_check（如 tsc）验证。
不要用文本格式假装调用工具（例如 "tool: name({...})"）；工具由系统以结构化方式提供。
`;

const YOU_COLOR = "\u001b[94m";
const ASSISTANT_COLOR = "\u001b[93m";
const RESET_COLOR = "\u001b[0m";

type JsonDict = Record<string, unknown>;
type ChatMessage = OpenAI.Chat.ChatCompletionMessageParam;

function resolveAbsPath(pathStr: string): string {
  let p = pathStr.replace(/^~(?=$|[/\\])/, process.env.HOME ?? process.env.USERPROFILE ?? "");
  if (!path.isAbsolute(p)) {
    p = path.resolve(process.cwd(), p);
  } else {
    p = path.resolve(p);
  }
  return p;
}

function readFileTool(filename: string): JsonDict {
  const fullPath = resolveAbsPath(filename);
  console.log(fullPath);
  const content = fs.readFileSync(fullPath, "utf-8");
  return {
    file_path: fullPath,
    content,
  };
}

function listFilesTool(dirPath: string): JsonDict {
  const fullPath = resolveAbsPath(dirPath);
  const allFiles: { filename: string; type: string }[] = [];
  for (const item of fs.readdirSync(fullPath, { withFileTypes: true })) {
    allFiles.push({
      filename: item.name,
      type: item.isFile() ? "file" : "dir",
    });
  }
  return {
    path: fullPath,
    files: allFiles,
  };
}

function editFileTool(filePath: string, oldStr: string, newStr: string): JsonDict {
  const fullPath = resolveAbsPath(filePath);
  if (oldStr === "") {
    fs.writeFileSync(fullPath, newStr, "utf-8");
    return {
      path: fullPath,
      action: "created_file",
    };
  }
  const original = fs.readFileSync(fullPath, "utf-8");
  if (original.indexOf(oldStr) === -1) {
    return {
      path: fullPath,
      action: "old_str not found",
    };
  }
  const edited = original.replace(oldStr, newStr);
  fs.writeFileSync(fullPath, edited, "utf-8");
  return {
    path: fullPath,
    action: "edited",
  };
}

/** A 方案：只允许表内检查，禁止任意 shell */
const CHECK_COMMANDS: Record<string, string> = {
  tsc: "npx tsc --noEmit",
  run_hello: "npx tsx hello.ts",
};

const OUTPUT_LIMIT = 8_000;

function truncateOutput(text: string): string {
  if (text.length <= OUTPUT_LIMIT) return text;
  return text.slice(text.length - OUTPUT_LIMIT);
}

function runCheckTool(check: string): JsonDict {
  const command = CHECK_COMMANDS[check];
  if (!command) {
    return {
      error: "unknown check",
      allowed: Object.keys(CHECK_COMMANDS),
    };
  }
  const result = spawnSync(command, {
    shell: true,
    encoding: "utf-8",
    cwd: process.cwd(),
  });
  return {
    check,
    command,
    exit_code: result.status,
    stdout: truncateOutput(result.stdout ?? ""),
    stderr: truncateOutput(result.stderr ?? ""),
  };
}

type ToolDef = {
  fn: (...args: any[]) => JsonDict;
  description: string;
  parameters: {
    type: "object";
    properties: Record<string, { type: string; description?: string }>;
    required?: string[];
  };
};

const TOOL_REGISTRY: Record<string, ToolDef> = {
  read_file: {
    fn: readFileTool,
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
    fn: listFilesTool,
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
    fn: editFileTool,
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
    fn: runCheckTool,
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

async function executeLlmCall(conversation: ChatMessage[]): Promise<any> {
  const response = await deepseekClient.chat.completions.create({
    messages: conversation,
    model: "deepseek-flash",
    thinking: { type: "enabled" },
    reasoning_effort: "high",
    stream: false,
    tools: buildOpenAITools(),
    tool_choice: "auto",
  } as any);
  console.log("======================LLM 输出 ======================");
  console.log(JSON.stringify(response, null, 2));
  console.log("========================================================");
  return response.choices[0].message;
}

async function runCodingAgentLoop(): Promise<void> {
  const conversation: ChatMessage[] = [
    {
      role: "system",
      content: SYSTEM_PROMPT,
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
      conversation.push({
        role: "user",
        content: userMsg.trim(),
      });
      while (true) {
        const assistantResp = await executeLlmCall(conversation);
        const toolInvocations = assistantResp.tool_calls ?? [];
        if (toolInvocations.length === 0) {
          console.log(`${ASSISTANT_COLOR}Assistant${RESET_COLOR}: ${assistantResp.content}`);
          conversation.push({
            role: "assistant",
            content: assistantResp.content,
          });
          break;
        }
        console.log(`${ASSISTANT_COLOR}Assistant${RESET_COLOR}: ${assistantResp.content}`);
        conversation.push(assistantResp as ChatMessage);
        for (const call of toolInvocations) {
          const name = call.function.name;
          const args = JSON.parse(call.function.arguments);
          const tool = TOOL_REGISTRY[name].fn;
          let resp: JsonDict | JsonDict[] = [];
          if (name === "read_file") {
            resp = tool((args.filename as string) ?? ".");
          } else if (name === "list_files") {
            resp = tool((args.path as string) ?? ".");
          } else if (name === "edit_file") {
            resp = tool(
              (args.path as string) ?? ".",
              (args.old_str as string) ?? "",
              (args.new_str as string) ?? "",
            );
          } else if (name === "run_check") {
            resp = tool((args.check as string) ?? "");
          }
          conversation.push({
            role: "tool",
            tool_call_id: call.id,
            content: JSON.stringify(resp),
          });
        }
      }
    }
  } finally {
    rl.close();
  }
}

runCodingAgentLoop();
