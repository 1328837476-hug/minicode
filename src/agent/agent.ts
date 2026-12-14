import type { requestPermission } from "../cli/confirm.js";
import { logger } from "../cli/logger.js";
import { MAX_STEPS } from "../config.js";
import { executeLlmCall } from "../llm/deepseek.js";
import type { ChatMessage } from "../llm/types.js";
import { createTurnApproval } from "../tools/approval.js";
import { executeToolCall } from "../tools/executor.js";
import type { ToolResult } from "../tools/types.js";

export async function runAgentTurn(
  conversation: ChatMessage[],
  prompt?: typeof requestPermission,
): Promise<void> {
  const confirm = createTurnApproval(prompt);
  for (let step = 1; step <= MAX_STEPS; step++) {
    const message = await executeLlmCall(conversation);
    const calls = message.tool_calls ?? [];
    if (!calls.length) {
      const text = message.content || message.refusal;
      if (text?.trim()) logger.assistant(text);
      conversation.push({ role: "assistant", content: text });
      return;
    }

    conversation.push(message);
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
        result = await executeToolCall(name, rawArgs, step, confirm);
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
