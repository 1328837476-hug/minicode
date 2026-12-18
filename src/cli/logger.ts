import { stderr, stdout } from "node:process";
import type OpenAI from "openai";
import { assistantText } from "../llm/response.js";
import { collapseReplyEchoes } from "./reply.js";

const configured = process.env.MINICODE_LOG_LEVEL?.trim().toLowerCase();
const level = configured || (process.env.MINICODE_DEBUG === "1" ? "debug" : "normal");
const verbose = level === "verbose" || level === "debug";
const responseLog = process.env.MINICODE_LOG_LLM_RESPONSE;
const color = stdout.isTTY && !process.env.NO_COLOR && process.env.TERM !== "dumb";

export function paint(code: number, text: string): string {
  return color ? `\x1b[${code}m${text}\x1b[0m` : text;
}

export function terminalText(text: string): string {
  return text.replace(/\r\n/g, "\n").replace(
    /[\u0000-\u0008\u000b-\u001f\u007f-\u009f\u2028-\u202e\u2066-\u2069]/g,
    (char) => char === "\r" ? "\\r" : `\\u${char.charCodeAt(0).toString(16).padStart(4, "0")}`,
  );
}

function field(value: string): string {
  const text = terminalText(value).replace(/\n/g, "\\n").replace(/\t/g, "\\t");
  return text.length > 160 ? `${text.slice(0, 157)}…` : text;
}

function summary(data: Record<string, unknown>): string {
  if (typeof data.content === "string") return `读取 ${data.content.length} 个字符`;
  if (Array.isArray(data.files)) return `${data.files.length} 个目录项`;
  if (typeof data.exit_code === "number") return `退出码 ${data.exit_code}`;
  if (data.action === "create_directory") return "目录已创建";
  if (data.action === "directory_exists") return "目录已存在";
  if (data.action === "create") return "已新建";
  if (data.action === "overwrite") return "已覆盖";
  if (data.action === "edit") return "已修改";
  if (data.action === "delete") return "已删除";
  return "";
}

function marker(selected: boolean): string {
  return selected ? paint(96, "❯") : " ";
}

function canMoveCursor(count: number): boolean {
  return stdout.isTTY && process.env.TERM !== "dumb" && stdout.columns >= (count >= 3 ? 48 : 21);
}

export const logger = {
  userPrompt: `${paint(94, "You")}: `,

  assistant(text: string) {
    stdout.write(`\n${paint(93, "Assistant")}: ${terminalText(collapseReplyEchoes(text))}\n\n`);
  },

  model(response: OpenAI.Chat.ChatCompletion, elapsedMs: number, streamed = false) {
    if (responseLog === "full") {
      const json = terminalText(JSON.stringify(response, null, 2));
      const title = streamed ? "LLM输出（流式组装）" : "LLM输出";
      stdout.write(`\n========  ${title}  ========\n${json}\n========  LLM输出结束  ========\n\n`);
    } else if (responseLog === "1") {
      const message = response.choices[0]?.message;
      const calls = Array.isArray(message?.tool_calls) ? message.tool_calls : [];
      const parts = ["LLM输出结束", `正文 ${message ? assistantText(message).length : 0} 字符`];
      for (const call of calls.slice(0, 3)) {
        const tool = call?.function;
        if (tool) parts.push(`${field(tool.name ?? "未知工具")}（参数 ${tool.arguments?.length ?? 0} 字符）`);
      }
      if (calls.length > 3) parts.push(`另有 ${calls.length - 3} 次调用`);
      stdout.write(`${paint(90, parts.join(" · "))}\n`);
    }
    if (!verbose) return;
    const usage = response.usage;
    const stats = usage
      ? `Token 输入 ${usage.prompt_tokens}，输出 ${usage.completion_tokens}，合计 ${usage.total_tokens}`
      : "未返回 Token 用量";
    const parts = [`模型耗时 ${Math.round(elapsedMs)} ms`, stats];
    if (level === "debug") {
      const choice = response.choices[0];
      parts.push(
        field(response.model ?? "未知模型"),
        `结束原因 ${field(choice?.finish_reason ?? "未知")}`,
        `工具调用 ${choice?.message?.tool_calls?.length ?? 0} 次`,
      );
    }
    stdout.write(`${paint(90, parts.join(" · "))}\n`);
  },

  toolStart(step: number, maxSteps: number, name: string, args: Record<string, string>) {
    const target = args.filename ?? args.path ?? args.check ?? "";
    let detail = "";
    if (verbose && name === "edit_file") {
      detail = ` · 匹配 ${args.old_str.length} 个字符，写入 ${args.new_str.length} 个字符`;
    }
    stdout.write(`  ${paint(96, "●")} [${step}/${maxSteps}] ${field(name)}(${field(target)})${detail}\n`);
  },

  /** 外部工具只打印来源和别名，参数留在确认菜单里。 */
  mcpStart(step: number, maxSteps: number, server: string, alias: string) {
    stdout.write(`  ${paint(96, "●")} [${step}/${maxSteps}] ${field(`mcp:${server}`)} ${field(alias)}\n`);
  },

  mcpOutcome(alias: string, ok: boolean, code: string, data: Record<string, unknown>, elapsedMs: number) {
    if (ok) {
      const extra = verbose
        ? ` · ${Math.round(elapsedMs)} ms · 截断 ${data.truncated === true} · 省略 ${Number(data.omittedBlocks ?? 0)}`
        : "";
      stdout.write(`    ${paint(32, "✓")} ${field(alias)}${extra}\n`);
      return;
    }
    stdout.write(`    ${paint(31, "✗")} ${field(alias)} · ${field(code)}\n`);
  },

  toolSuccess(data: Record<string, unknown>) {
    const detail = verbose ? summary(data) : "";
    stdout.write(`    ${paint(32, "✓")} 成功${detail ? ` · ${detail}` : ""}\n`);
  },

  toolError(name: string, code: string, message: string) {
    stdout.write(`    ${paint(31, "✗")} ${field(name)} · ${field(code)} · ${field(message)}\n`);
  },

  permission(message: string, labels: string[], selected: number) {
    const movable = canMoveCursor(labels.length);
    const rows = labels.map((label, index) =>
      `  ${marker(movable && index === selected)} ${index + 1}. ${label}`,
    );
    stdout.write(`\n${terminalText(message)}（↑↓ 选择，回车确认）\n\n${rows.join("\n")}`);
    if (!movable) stdout.write(`\n❯ ${selected + 1}`);
  },

  selection(selected: number, count: number) {
    if (!canMoveCursor(count)) {
      stdout.write(`\r❯ ${selected + 1}`);
      return;
    }
    const markers = Array.from({ length: count }, (_, index) => `  ${marker(index === selected)}`);
    stdout.write(`\r\x1b[${count - 1}A${markers.join("\r\x1b[1B")}\r`);
  },

  permissionEnd() {
    stdout.write("\n");
  },

  notice(message: string) {
    stdout.write(`${terminalText(message)}\n`);
  },

  error(message: string) {
    stderr.write(`${terminalText(message)}\n`);
  },
};
