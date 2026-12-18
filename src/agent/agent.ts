import type { requestPermission } from "../cli/confirm.js";
import { logger } from "../cli/logger.js";
import { requestWithDisplay } from "../cli/model-output.js";
import { MAX_STEPS } from "../config.js";
import { executeLlmCall } from "../llm/deepseek.js";
import { assistantText } from "../llm/response.js";
import type { ChatMessage } from "../llm/types.js";
import { createTurnApproval } from "../tools/approval.js";
import { cancelled, toolFailure } from "../tools/errors.js";
import { createToolCatalog, type ToolCatalog } from "../tools/catalog.js";
import { executeToolCall } from "../tools/executor.js";
import type { ToolFailure } from "../tools/types.js";

export async function runAgentTurn(
  conversation: ChatMessage[],
  prompt?: typeof requestPermission,
  signal?: AbortSignal,
  catalog: ToolCatalog = createToolCatalog(),
): Promise<void> {
  const confirm = createTurnApproval(prompt, signal);

  for (let step = 1; step <= MAX_STEPS; step++) {
    const snapshot = catalog.snapshot();
    let message;
    try {
      signal?.throwIfAborted();
      message = await requestWithDisplay(
        (history, options) => executeLlmCall(history, { ...options, tools: snapshot.specs }),
        conversation,
        signal,
      );
      signal?.throwIfAborted();
    } catch (error) {
      if (signal?.aborted || (error instanceof Error && error.name === "AbortError")) {
        logger.notice("本轮已取消。");
        return; // 还没 push 助手消息，不要写半成品
      }
      throw error;
    }

    const calls = message.tool_calls ?? [];
    if (!calls.length) {
      const text = assistantText(message);
      logger.assistant(text);
      conversation.push({ role: "assistant", content: text });
      return;
    }

    conversation.push(message);
    let skipped: ToolFailure | undefined;

    for (const call of calls) {
      const { name, arguments: rawArgs } = call.function;
      const result = skipped ?? await executeToolCall(name, rawArgs, step, confirm, signal, snapshot);
      if (!skipped) {
        const mcpLogged = result.success
          ? result.data.source === "mcp"
          : result.error.details?.source === "mcp";
        if (result.success) {
          if (!mcpLogged) logger.toolSuccess(result.data);
        } else if (result.error.code === "CANCELLED") skipped = cancelled();
        else if (result.error.code === "USER_DENIED") {
          skipped = toolFailure("USER_DENIED", "用户已拒绝先前操作，本步其余工具未执行");
        } else if (!mcpLogged) logger.toolError(name, result.error.code, result.error.message);
      }

      conversation.push({
        role: "tool",
        tool_call_id: call.id,
        content: JSON.stringify(result),
      });
    }

    if (skipped || signal?.aborted) {
      logger.notice(
        skipped?.error.code === "USER_DENIED"
          ? "用户已拒绝操作，本轮已停止，已执行的操作不会自动撤销。"
          : "本轮已取消，已执行的操作不会自动撤销。",
      );
      return;
    }
  }

  logger.notice(`已达到最大执行步数 ${MAX_STEPS}，本轮任务已暂停。`);
}
