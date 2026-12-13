/**
 * TypeScript 翻译版 — 源文件：
 * C:\Users\fink\Desktop\experiment\web\agent\coding_agent_from_scratch.py
 *
 * 仅作语言对照，不做完善；行为与原 Python 草稿对齐。
 */
import * as fs from "node:fs";
import * as path from "node:path";
import * as readline from "node:readline/promises";
import { stdin as input, stdout as output } from "node:process";
import OpenAI from "openai";
import "dotenv/config";

const deepseekClient = new OpenAI({
  baseURL: 'https://api.deepseek.com',
  apiKey: process.env.DEEPSEEK_API_KEY,
});
const SYSTEM_PROMPT = `
你是一个代码助手，你的目标是帮助完成代码任务。
你有访问一系列工具的能力，你可以执行这些工具。
以下是你可用的工具列表：

{tool_list_str}

When you want to use a tool reply with exactly one line in the format: 'tool: TOOL_NAME({{JSON_ARGS}})' and nothing else.
Use compact single-line JSON with double quotes. After receiving a tool_result(...) message, continue the task.
If no tool is needed, respond normally.
`;

const YOU_COLOR = "\u001b[94m";
const ASSISTANT_COLOR = "\u001b[93m";
const RESET_COLOR = "\u001b[0m";

type JsonDict = Record<string, unknown>;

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
  /**
   * Gets the full content of a file provided by the user.
   * :param filename: The name of the file to read.
   * :return: The full content of the file.
   */
  const fullPath = resolveAbsPath(filename);
  console.log(fullPath);
  const content = fs.readFileSync(fullPath, "utf-8");
  return {
    file_path: fullPath,
    content,
  };
}

function listFilesTool(dirPath: string): JsonDict {
  /**
   * Lists the files in a directory provided by the user.
   * :param path: The path to the directory to list files from.
   * :return: A list of files in the directory.
   */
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
  /**
   * Replaces first occurrence of old_str with new_str in file. If old_str is empty, creates/overwrites file with new_str.
   * :param path: The path to the file to edit.
   * :param old_str: The string to replace.
   * :param new_str: The string to replace with.
   * :return: A dictionary with the path to the file and the action taken.
   */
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

// Python 用函数对象；TS 侧用同名注册表 + 手写 docstring/signature 字符串（等价于 inspect）
const TOOL_REGISTRY: Record<
  string,
  {
    fn: (...args: any[]) => JsonDict;
    docstring: string;
    signature: string;
  }
> = {
  read_file: {
    fn: readFileTool,
    docstring: `
    Gets the full content of a file provided by the user.
    :param filename: The name of the file to read.
    :return: The full content of the file.
    `,
    signature: "(filename: str) -> Dict[str, Any]",
  },
  list_files: {
    fn: listFilesTool,
    docstring: `
    Lists the files in a directory provided by the user.
    :param path: The path to the directory to list files from.
    :return: A list of files in the directory.
    `,
    signature: "(path: str) -> Dict[str, Any]",
  },
  edit_file: {
    fn: editFileTool,
    docstring: `
    Replaces first occurrence of old_str with new_str in file. If old_str is empty, creates/overwrites file with new_str.
    :param path: The path to the file to edit.
    :param old_str: The string to replace.
    :param new_str: The string to replace with.
    :return: A dictionary with the path to the file and the action taken.
    `,
    signature: "(path: str, old_str: str, new_str: str) -> Dict[str, Any]",
  },
};

function getToolStrRepresentation(toolName: string): string {
  const tool = TOOL_REGISTRY[toolName];
  return `
    Name: ${toolName}
    Description: ${tool.docstring}
    Signature: ${tool.signature}
    `;
}

function createFullSystemPrompt(): string {
  let toolStrRepr = "";
  for (const toolName of Object.keys(TOOL_REGISTRY)) {
    toolStrRepr += "TOOL\n===" + getToolStrRepresentation(toolName);
    toolStrRepr += `\n${"=".repeat(15)}\n`;
  }
  return SYSTEM_PROMPT.replace("{tool_list_str}", toolStrRepr);
}

function extractToolInvocations(text: string): [string, JsonDict][] {
  /**
   * Return list of (tool_name, args) requested in 'tool: name({...})' lines.
   *
   * The parser expects single-line, compact JSON in parentheses.
   */
  const invocations: [string, JsonDict][] = [];
  for (const rawLine of text.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line.startsWith("tool:")) {
      continue;
    }
    // Expected format: tool: NAME(JSON)
    try {
      const after = line.slice("tool:".length).trim();
      const paren = after.indexOf("(");
      const name = after.slice(0, paren).trim();
      const rest = after.slice(paren + 1);
      // Python: json.JSONDecoder().raw_decode(rest) — 允许尾部多余字符
      const args = JSON.parse(rest.replace(/\)\s*$/, "")) as JsonDict;
      invocations.push([name, args]);
    } catch {
      // Ignore malformed tool requests
      continue;
    }
  }
  return invocations;
}

async function executeLlmCall(
  conversation: { role: string; content: string }[],
): Promise<string> {
  const response = await deepseekClient.chat.completions.create({
    messages: conversation ,
    model: "deepseek-flash",
    thinking: {"type": "enabled"},
    reasoning_effort: "high",
    stream: false,
  } as any);
  const text = response.choices[0].message.content ?? "";
  console.log("===== LLM 输出 =====");
  console.log(text);
  return text;
}

async function runCodingAgentLoop(): Promise<void> {
  const conversation: { role: string; content: string }[] = [
    {
      role: "system",
      content: createFullSystemPrompt(),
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
        const toolInvocations = extractToolInvocations(assistantResp);
        if (toolInvocations.length === 0) {
          console.log(`${ASSISTANT_COLOR}Assistant${RESET_COLOR}: ${assistantResp}`);
          conversation.push({
            role: "assistant",
            content: assistantResp,
          });
          break;
        }
        console.log(`${ASSISTANT_COLOR}Assistant${RESET_COLOR}: ${assistantResp}`);
        conversation.push({
          role: "assistant",
          content: assistantResp,
        });
        for (const [name, args] of toolInvocations) {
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
          }
          conversation.push({
            role: "user",
            content: `tool_result(${JSON.stringify(resp)})`,
          });
        }
      }
    }
  } finally {
    rl.close();
  }
}

runCodingAgentLoop();
