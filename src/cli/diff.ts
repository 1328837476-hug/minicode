import * as path from "node:path";
import { stdout } from "node:process";
import { diffArrays } from "diff";
import { WORKSPACE_ROOT } from "../security/workspace.js";
import type { EditPlan } from "../tools/types.js";
import { paint, terminalText } from "./logger.js";

const previewLimit = 15;
const contextLines = 3;
const labels = { create: "新建文件", edit: "替换文本", overwrite: "覆盖整个文件", delete: "永久删除文件" };
type Block = { sign: "+" | "-" | " "; start: number; lines: string[] };
type DiffPreview = Pick<EditPlan, "action" | "path" | "originalContent" | "newContent"> & {
  missingParent?: string;
};

function buildDiff(plan: DiffPreview) {
  const before = plan.originalContent ? plan.originalContent.split(/(?<=\n)/) : [];
  const after = plan.newContent ? plan.newContent.split(/(?<=\n)/) : [];
  const changes = before.length && after.length
    ? diffArrays(before, after, { maxEditLength: 1000, timeout: 80 })
    : undefined;
  const blocks: Block[] = [];
  if (!changes) {
    if (before.length) blocks.push({ sign: "-", start: 1, lines: before });
    if (after.length) blocks.push({ sign: "+", start: 1, lines: after });
    return { blocks, fallback: before.length > 0 && after.length > 0 };
  }

  let oldLine = 1;
  let newLine = 1;
  for (const [index, change] of changes.entries()) {
    const lines = change.value;
    if (change.removed) blocks.push({ sign: "-", start: oldLine, lines });
    else if (change.added) blocks.push({ sign: "+", start: newLine, lines });
    else {
      const head = index > 0 ? Math.min(contextLines, lines.length) : 0;
      const tail = index < changes.length - 1 ? Math.max(head, lines.length - contextLines) : lines.length;
      if (head) blocks.push({ sign: " ", start: newLine, lines: lines.slice(0, head) });
      if (tail < lines.length) blocks.push({ sign: " ", start: newLine + tail, lines: lines.slice(tail) });
    }
    if (!change.added) oldLine += lines.length;
    if (!change.removed) newLine += lines.length;
  }
  return { blocks, fallback: false };
}

function clipLine(text: string, width: number): string {
  let used = 0;
  let index = 0;
  for (const char of text) {
    used += char.charCodeAt(0) < 128 ? 1 : 2;
    if (used > width) return text.slice(0, index) + "…";
    index += char.length;
  }
  return text;
}

export function previewDiff(plan: DiffPreview): (() => void) | undefined {
  const filename = path.relative(WORKSPACE_ROOT, plan.path).split(path.sep).join("/");
  const target = terminalText(JSON.stringify(filename));
  const { blocks, fallback } = buildDiff(plan);
  const counts = { "+": 0, "-": 0, " ": 0 };
  for (const block of blocks) counts[block.sign] += block.lines.length;
  const total = counts["+"] + counts["-"] + counts[" "];
  const stats = `${paint(32, `+${counts["+"]}`)} ${paint(31, `-${counts["-"]}`)}`;
  const heading = `${paint(90, "╭─")} ${labels[plan.action]}  ${target}  ${stats}`;

  function render(full: boolean): boolean {
    const rows = [heading];
    if (plan.action === "create" && plan.missingParent) {
      const parent = path.relative(WORKSPACE_ROOT, plan.missingParent).split(path.sep).join("/");
      rows.push(`│ 同时补建目录 ${terminalText(JSON.stringify(parent))}`);
    }
    if (fallback) rows.push("│ 改动较大，按整份替换统计");
    const hidden = full ? 0 : Math.max(0, total - previewLimit);
    const stop = counts["+"] && counts["-"] ? 8 : previewLimit;
    let position = 0;
    let clipped = false;
    for (const { sign, start, lines } of blocks) {
      for (let offset = 0; offset < lines.length; offset++, position++) {
        if (hidden && position === stop) rows.push(`│ … 已折叠 ${hidden} 行`);
        if (position >= stop && position < stop + hidden) continue;
        const number = String(start + offset).padStart(4);
        const raw = lines[offset];
        const text = terminalText(raw.replace(/\r?\n$/, "")).replace(/\t/g, "\\t");
        const width = Math.max(8, (stdout.columns || 100) - number.length - 8);
        const visible = full ? text : clipLine(text, width);
        if (visible !== text) clipped = true;
        const body = `${sign} ${visible}`;
        const colored = sign === " " ? body : paint(sign === "+" ? 32 : 31, body);
        rows.push(`${paint(90, `│ ${number}`)} ${colored}`);
        if (!raw.endsWith("\n")) rows.push("│      文件末尾无换行");
      }
    }
    if (clipped) rows.push("│ … 长行已截短");
    rows.push(paint(90, "╰─"));
    stdout.write(`\n${rows.join("\n")}\n`);
    return hidden > 0 || clipped;
  }

  if (render(false)) return () => render(true);
}
