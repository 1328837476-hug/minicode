import * as readline from "node:readline/promises";
import { stdin as input, stdout as output } from "node:process";
import { ERROR_RECOVERY_PROMPT, SYSTEM_PROMPT } from "../agent/prompts.js";
import type { ChatMessage } from "../llm/types.js";
import { logger } from "./logger.js";

export async function runCodingAgentLoop(
  runTurn: (conversation: ChatMessage[]) => Promise<void>,
): Promise<void> {
  const conversation: ChatMessage[] = [
    {
      role: "system",
      content: SYSTEM_PROMPT + ERROR_RECOVERY_PROMPT,
    },
  ];

  while (!input.readableEnded && !input.destroyed) {
    const rl = readline.createInterface({ input, output });
    let userMsg: string;
    try {
      userMsg = await rl.question(logger.userPrompt);
    } catch {
      break;
    } finally {
      rl.close();
    }
    if (!userMsg.trim()) continue;
    conversation.push({ role: "user", content: userMsg.trim() });
    try {
      await runTurn(conversation);
    } catch (error) {
      const reason = error instanceof Error ? error.message : String(error);
      logger.error(`本轮任务中断，已保留会话：${reason}`);
    }
  }
}
