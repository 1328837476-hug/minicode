import { stdout } from "node:process";
import type { ChatMessage, ModelProgress, RequestModel } from "../llm/types.js";
import { logger, terminalText } from "./logger.js";
import { withModelSpinner } from "./spinner.js";

export function previewLine(preview: string, columns: number): string {
  const prefix = "正在生成… ";
  const text = terminalText(preview).replace(/\s+/g, " ").trim();
  const chars = Array.from(text);
  let remaining = columns - 4 - prefix.length * 2;
  let start = chars.length;
  while (start > 0) {
    remaining -= chars[start - 1].charCodeAt(0) < 128 ? 1 : 2;
    if (remaining < 0) break;
    start--;
  }
  return prefix + chars.slice(start).join("");
}

export async function requestWithDisplay(
  request: RequestModel,
  history: ChatMessage[],
  signal?: AbortSignal,
) {
  const start = performance.now();
  let preview = "";
  let preparingTools = false;

  function onProgress(event: ModelProgress) {
    preparingTools = event.type === "tools";
    if (event.type === "text") {
      preview = (preview + event.delta).slice(-160).replace(/^[\uDC00-\uDFFF]/, "");
    }
  }

  const result = await withModelSpinner(
    visible => request(history, { signal, onProgress: visible ? onProgress : undefined }),
    stdout,
    columns => {
      if (preparingTools) return "正在准备工具…";
      if (preview) return previewLine(preview, columns);
    },
  );

  signal?.throwIfAborted();
  logger.model(result.response, performance.now() - start, result.streamed);
  return result.message;
}
