import type OpenAI from "openai";
import type { AssistantMessage } from "./types.js";

export function assistantText(message: AssistantMessage): string {
  return message.content?.trim() ? message.content : message.refusal ?? "";
}

export function validateResponse(response: OpenAI.Chat.ChatCompletion): AssistantMessage {
  if (response.choices.length !== 1) throw new Error("模型必须返回一个候选回答。");
  const { message, finish_reason: reason } = response.choices[0];
  if (!message) throw new Error("模型未返回消息。");
  if (message.role !== "assistant") throw new Error("模型消息角色必须是 assistant。");
  if ((message.content != null && typeof message.content !== "string") ||
      (message.refusal != null && typeof message.refusal !== "string")) {
    throw new Error("模型正文或拒答格式错误。");
  }
  if (reason === "length") throw new Error("响应因长度限制被截断。");
  if (reason !== "stop" && reason !== "tool_calls") {
    throw new Error(`模型响应未正常结束：${reason ?? "缺少终止帧"}`);
  }

  const calls = message.tool_calls ?? [];
  if (!Array.isArray(calls) || (reason === "tool_calls") !== (calls.length > 0)) {
    throw new Error("结束原因与工具调用列表不一致。");
  }
  if (!calls.length) {
    if (!assistantText(message).trim()) throw new Error("模型未返回回答或工具调用。");
    return message;
  }
  const ids = new Set<string>();
  for (const call of calls) {
    if (call?.type !== "function" || typeof call.id !== "string" || !call.id.trim() ||
        typeof call.function?.name !== "string" || !call.function.name.trim() ||
        typeof call.function.arguments !== "string") {
      throw new Error("模型返回的工具调用格式不完整。");
    }
    if (ids.has(call.id)) throw new Error("工具调用 ID 重复。");
    ids.add(call.id);
  }
  return message;
}
