import { runAgentTurn } from "./agent/agent.js";
import type { AssistantMessage, ChatMessage } from "./llm/types.js";
import { executeToolCall } from "./tools/executor.js";

async function simulateModel(messages: ChatMessage[]): Promise<AssistantMessage> {
  const last = messages.at(-1);
  if (last?.role === "user") {
    console.log("① 模拟模型请求读取 package.json，接下来由真实工具检查权限并读取文件。");
    return {
      role: "assistant",
      content: null,
      refusal: null,
      tool_calls: [{
        id: "demo-read",
        type: "function",
        function: { name: "read_file", arguments: JSON.stringify({ filename: "package.json" }) },
      }],
    };
  }

  if (last?.role !== "tool" || typeof last.content !== "string") {
    throw new Error("演示需要一条工具返回的消息。");
  }
  console.log("② 模拟模型收到了工具结果，这次直接回答问题。");
  const result = JSON.parse(last.content);
  const content = result.success
    ? `npm start 会运行 ${JSON.parse(result.data.content).scripts.start}。`
    : `读取失败，${result.error.message}`;
  return { role: "assistant", content, refusal: null };
}

const question = "npm start 会运行什么命令？";
const conversation: ChatMessage[] = [{ role: "user", content: question }];
console.log(`离线演示 · ${question}`);
await runAgentTurn(conversation, { executeLlmCall: simulateModel, executeToolCall });
console.log("③ 对话记录里的角色顺序", conversation.map(message => message.role).join(" → "));
