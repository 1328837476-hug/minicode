import OpenAI from "openai";
import { logger } from "../cli/logger.js";
import { withModelSpinner } from "../cli/spinner.js";
import { TOOL_REGISTRY } from "../tools/registry.js";
import type { AssistantMessage, ChatMessage } from "./types.js";

const deepseekClient = new OpenAI({
  baseURL: "https://api.deepseek.com",
  apiKey: process.env.DEEPSEEK_API_KEY,
});

function buildOpenAITools() {
  return Object.entries(TOOL_REGISTRY).map(([name, tool]) => ({
    type: "function" as const,
    function: {
      name,
      description: tool.description,
      parameters: tool.parameters,
    },
  }));
}

export async function executeLlmCall(conversation: ChatMessage[]): Promise<AssistantMessage> {
  const tools = buildOpenAITools();
  const request = {
    messages: conversation,
    model: "deepseek-flash",
    thinking: { type: "enabled" as const },
    reasoning_effort: "high" as const,
    stream: false as const,
    ...(tools.length ? { tools, tool_choice: "auto" as const } : {}),
  };
  const start = performance.now();
  const response = await withModelSpinner(() => deepseekClient.chat.completions.create(request));
  logger.model(response, performance.now() - start);

  const message = response.choices[0]?.message;
  if (!message) throw new Error("模型未返回消息。");
  const calls = message.tool_calls ?? [];
  if (!Array.isArray(calls) || calls.some(call =>
    !call?.id || !call.function?.name || typeof call.function.arguments !== "string"
  )) {
    throw new Error("模型返回的工具调用格式不完整。");
  }
  if (!calls.length && !message.content?.trim() && !message.refusal) {
    throw new Error("模型未返回回答或工具调用。");
  }
  return message;
}
