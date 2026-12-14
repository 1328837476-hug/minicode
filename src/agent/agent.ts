import { logger } from "../cli/logger.js";
import { MAX_STEPS } from "../config.js";
import type { AssistantMessage, ChatMessage } from "../llm/types.js";
import type { ToolResult } from "../tools/types.js";

interface AgentDependencies {
  executeLlmCall(conversation: ChatMessage[]): Promise<AssistantMessage>;
  executeToolCall(name: string, rawArgs: string, step: number): Promise<ToolResult>;
}

export async function runAgentTurn(
  conversation: ChatMessage[],
  { executeLlmCall, executeToolCall }: AgentDependencies,
): Promise<void> {
  for (let step = 1; step <= MAX_STEPS; step++) {
    const message = await executeLlmCall(conversation);
    const calls = message.tool_calls ?? [];
    const text = message.content || message.refusal;
    if (text?.trim()) logger.assistant(text);

    if (!calls.length) {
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
        result = await executeToolCall(name, rawArgs, step);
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
