import { cancelled, errorCode, toolFailure } from "../tools/errors.js";
import type { ToolFailure, ToolResult } from "../tools/types.js";

const MAX_TEXT = 8000;

type Projectable = {
  content?: readonly unknown[];
  isError?: boolean;
  structuredContent?: unknown;
};

export type Projected = {
  source: "mcp";
  server: string;
  tool: string;
  text: string;
  truncated: boolean;
  omittedBlocks: number;
};

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

function clip(text: string): { text: string; truncated: boolean } {
  const chars = Array.from(text);
  if (chars.length <= MAX_TEXT) return { text, truncated: false };
  return { text: chars.slice(0, MAX_TEXT).join(""), truncated: true };
}

/** 把外部工具结果收成固定字段。图片、链接和 _meta 不会进入文本。 */
export function projectResult(server: string, tool: string, result: Projectable): ToolResult {
  const blocks = Array.isArray(result.content) ? result.content : [];
  const texts: string[] = [];
  let omittedBlocks = 0;

  for (const block of blocks) {
    if (!isRecord(block)) {
      omittedBlocks += 1;
      continue;
    }
    if (block.type === "text" && typeof block.text === "string") {
      if (block.text.trim().length > 0) texts.push(block.text);
      continue;
    }
    omittedBlocks += 1;
  }

  let text = "";
  if (texts.length > 0) {
    text = texts.join("\n");
  } else if (result.structuredContent !== undefined) {
    text = JSON.stringify(result.structuredContent);
  } else if (omittedBlocks > 0) {
    return toolFailure("MCP_UNSUPPORTED_CONTENT", "外部工具没有可显示的文本", {
      source: "mcp",
      server,
      tool,
      omittedBlocks,
    });
  }

  const clipped = clip(text);
  const data: Projected = {
    source: "mcp",
    server,
    tool,
    text: clipped.text,
    truncated: clipped.truncated,
    omittedBlocks,
  };
  if (result.isError === true) {
    return toolFailure("MCP_TOOL_ERROR", "外部工具执行失败", data);
  }
  return { success: true, data };
}

function extraDetails(error: unknown): Record<string, unknown> | undefined {
  if (!isRecord(error) || !isRecord(error.details)) return undefined;
  return error.details;
}

/** 把调用异常收成工具失败。只有取消和明确的本地拒绝会停下整轮。 */
export function mapCallError(error: unknown): ToolFailure {
  const details = extraDetails(error);
  if (error instanceof Error && error.name === "AbortError") return cancelled(details);
  const code = errorCode(error);
  if (code === "CANCELLED") return cancelled(details);
  if (code === "USER_DENIED") return toolFailure("USER_DENIED", "用户拒绝调用外部工具", details);
  if (code === "TIMEOUT" || code === "REQUEST_TIMEOUT") {
    return toolFailure("TIMEOUT", "外部工具调用超时", details);
  }
  if (code === "MCP_DISCONNECTED" || code === "NOT_CONNECTED" || code === "CONNECTION_CLOSED") {
    return toolFailure("MCP_DISCONNECTED", "外部服务已断开", details);
  }
  if (typeof code === "number") {
    return toolFailure("MCP_RPC_ERROR", "外部服务返回协议错误", { rpcCode: code });
  }
  return toolFailure("MCP_PROTOCOL_ERROR", "外部调用失败", details);
}
