import * as path from "node:path";
import { stderr, stdout } from "node:process";
import type OpenAI from "openai";

const configured = process.env.MINICODE_LOG_LEVEL?.trim().toLowerCase();
const level = configured || (process.env.MINICODE_DEBUG === "1" ? "debug" : "normal");
const verbose = level === "verbose" || level === "debug";
const logLlmResponse = process.env.MINICODE_LOG_LLM_RESPONSE === "1";
const color = stdout.isTTY && !process.env.NO_COLOR && process.env.TERM !== "dumb";

function paint(code: number, text: string): string {
  return color ? `\x1b[${code}m${text}\x1b[0m` : text;
}

function terminalText(text: string): string {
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
  if (data.action === "create") return "已新建";
  if (data.action === "overwrite") return "已覆盖";
  if (data.action === "edit") return "已修改";
  return "";
}

function diffLines(marker: "+" | "-", content: string): string[] {
  if (!content) return [];
  const lines = terminalText(content).split("\n");
  if (lines.at(-1) === "") lines.pop();
  const border = paint(90, "│");
  return lines.map((line) => `${border} ${paint(marker === "+" ? 32 : 31, `${marker} ${line}`)}`);
}

function marker(selected: boolean): string {
  return selected ? paint(96, "❯") : " ";
}

function canMoveCursor(): boolean {
  return stdout.isTTY && process.env.TERM !== "dumb" && !(stdout.columns > 0 && stdout.columns < 9);
}

export const logger = {
  userPrompt: `${paint(94, "You")}: `,

  assistant(text: string) {
    stdout.write(`\n${paint(93, "Assistant")}: ${terminalText(text)}\n\n`);
  },

  model(response: OpenAI.Chat.ChatCompletion, elapsedMs: number) {
    if (logLlmResponse) {
      const json = terminalText(JSON.stringify(response, null, 2));
      stdout.write(`\n========  LLM输出  ========\n${json}\n========  LLM输出结束  ========\n\n`);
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

  toolSuccess(data: Record<string, unknown>) {
    const detail = verbose ? summary(data) : "";
    stdout.write(`    ${paint(32, "✓")} 成功${detail ? ` · ${detail}` : ""}\n`);
  },

  toolError(name: string, code: string, message: string) {
    stdout.write(`    ${paint(31, "✗")} ${field(name)} · ${field(code)} · ${field(message)}\n`);
  },

  diff(
    action: "create" | "edit" | "overwrite",
    filename: string,
    before: string | null,
    after: string,
    line?: number,
  ) {
    const labels = { create: "新建文件", edit: "替换文本", overwrite: "覆盖整个文件" };
    const target = terminalText(JSON.stringify(filename.split(path.sep).join("/")));
    const heading = `${labels[action]}  ${target}${line ? ` · 第 ${line} 行起` : ""}`;
    const removed = diffLines("-", before ?? "");
    const added = diffLines("+", after);
    const counts = `${paint(32, `+${added.length}`)} ${paint(31, `-${removed.length}`)}`;
    const block = [
      `${paint(90, "╭─")} ${heading}`,
      removed.join("\n"),
      added.join("\n"),
      `${paint(90, "╰─")} ${counts}  ${target}`,
    ];
    stdout.write(`\n${block.filter(Boolean).join("\n")}\n`);
  },

  permission(message: string) {
    const compact = stdout.columns > 0 && stdout.columns < 18;
    const yes = compact ? "Y" : "允许一次";
    const no = compact ? "N" : "拒绝";
    const movable = canMoveCursor();
    stdout.write(
      `\n${terminalText(message)}（↑↓ 选择，回车确认，Y/N 快捷键）\n\n` +
      `    1. ${yes}\n  ${marker(movable)} 2. ${no}` +
      (movable ? "" : "\n❯ 2"),
    );
  },

  selection(allow: boolean) {
    if (!canMoveCursor()) {
      stdout.write(`\r❯ ${allow ? 1 : 2}`);
      return;
    }
    stdout.write(`\r\x1b[1A  ${marker(allow)}\r\x1b[1B  ${marker(!allow)}\r`);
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
