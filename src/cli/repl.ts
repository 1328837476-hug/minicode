import * as readline from "node:readline/promises";
import { stdin, stdout } from "node:process";
import { PassThrough, type Readable, type Writable } from "node:stream";
import { ERROR_RECOVERY_PROMPT, SYSTEM_PROMPT } from "../agent/prompts.js";
import type { ChatMessage } from "../llm/types.js";
import type { requestPermission } from "./confirm.js";
import { logger } from "./logger.js";

export async function* readMessages(
  input: Readable & { isTTY?: boolean } = stdin,
  output: Writable & { isTTY?: boolean; columns?: number } = stdout,
): AsyncGenerator<string> {
  if (!input.isTTY) {
    const lines = readline.createInterface({ input, crlfDelay: Infinity });
    yield* lines;
    return;
  }

  while (!input.readableEnded && !input.destroyed) {
    const display = Object.assign(new PassThrough(), { columns: output.columns });
    display.on("data", chunk => output.write(chunk));
    const rl = readline.createInterface({ input, output: display, terminal: !!output.isTTY });
    const onResize = () => {
      if (display.columns === output.columns) return;
      display.columns = output.columns;
      if (rl.line) display.emit("resize");
    };
    output.on("resize", onResize);
    const controller = new AbortController();
    rl.once("close", () => controller.abort());
    let message: string;
    try {
      message = await rl.question(logger.userPrompt, { signal: controller.signal });
    } catch (error) {
      if (controller.signal.aborted) return;
      throw error;
    } finally {
      output.off("resize", onResize);
      rl.close();
    }
    yield message;
  }
}

export async function runCodingAgentLoop(
  runTurn: (
    conversation: ChatMessage[],
    prompt?: typeof requestPermission,
    signal?: AbortSignal,
  ) => Promise<void>,
): Promise<void> {
  const conversation: ChatMessage[] = [
    {
      role: "system",
      content: SYSTEM_PROMPT + ERROR_RECOVERY_PROMPT,
    },
  ];

  for await (const userMsg of readMessages()) {
    if (!userMsg.trim()) continue;
    conversation.push({ role: "user", content: userMsg.trim() });
    const controller = new AbortController();
    const onSigInt = () => {
      controller.abort();
    };
    process.on("SIGINT", onSigInt);
    try {
      await runTurn(conversation, undefined, controller.signal);
    } catch (error) {
      const reason = error instanceof Error ? error.message : String(error);
      logger.error(`本轮任务中断，已保留会话：${reason}`);
    } finally {
      process.off("SIGINT", onSigInt); // 必须卸掉，否则监听器会越积越多
    }
  }
}
