import { stdin as input, stdout as output } from "node:process";
import { logger } from "./logger.js";

const labels = {
  once: "允许一次（Y）",
  deny: "拒绝（N）",
  turn: "本轮允许建目录及新建、修改文件（A）",
  details: "展开完整改动（D）",
};
type Choice = keyof typeof labels;

export async function requestPermission(
  message: string,
  isEdit: boolean,
  expand?: () => void,
  signal?: AbortSignal,
): Promise<Exclude<Choice, "details">> {
  const options: Choice[] = isEdit ? ["once", "deny", "turn"] : ["once", "deny"];
  if (expand) {
    const choice = await selectChoice(message, [...options, "details"], signal);
    if (choice !== "details") return choice;
    expand();
  }
  const choice = await selectChoice(message, options, signal);
  return choice === "details" ? "deny" : choice;
}

async function selectChoice(message: string, options: Choice[], signal?: AbortSignal): Promise<Choice> {
  signal?.throwIfAborted();
  if (!input.isTTY || !output.isTTY || input.readableEnded || input.destroyed) return "deny";
  let selected = options.indexOf("deny");
  logger.permission(message, options.map(option => labels[option]), selected);

  const wasRaw = input.isRaw;
  const wasPaused = input.isPaused();
  let finish: (choice: Choice) => void;
  let fail: (error: Error) => void;
  const choice = new Promise<Choice>((resolve, reject) => {
    finish = resolve;
    fail = reject;
  });
  const cancel = () => finish("deny");
  const abort = () =>
    fail(Object.assign(new Error("本轮已取消"), { name: "AbortError" }));
  const onData = (chunk: Buffer | string) => {
    const key = chunk.toString();
    if (key === "\x1b[A" || key === "\x1b[B" || key === "\x1bOA" || key === "\x1bOB") {
      const direction = key.endsWith("A") ? -1 : 1;
      selected = (selected + direction + options.length) % options.length;
      logger.selection(selected, options.length);
    } else if (key === "\r" || key === "\n") {
      finish(options[selected]);
    } else if (key === "y" || key === "Y") {
      finish("once");
    } else if (options.includes("turn") && (key === "a" || key === "A")) {
      finish("turn");
    } else if (options.includes("details") && (key === "d" || key === "D")) {
      finish("details");
    } else if (key === "n" || key === "N" || key === "\x1b" || key === "\x04") {
      cancel();
    } else if (key === "\x03") {
      abort();
    }
  };

  try {
    input.setRawMode(true);
    signal?.addEventListener("abort", abort, { once: true });
    input.on("data", onData);
    input.once("end", cancel);
    input.once("close", cancel);
    input.once("error", cancel);
    input.resume();
    const result = await choice;
    if (result !== options[selected]) logger.selection(options.indexOf(result), options.length);
    return result;
  } finally {
    signal?.removeEventListener("abort", abort);
    input.off("data", onData);
    input.off("end", cancel);
    input.off("close", cancel);
    input.off("error", cancel);
    if (wasPaused) input.pause();
    if (!input.destroyed) input.setRawMode(wasRaw);
    logger.permissionEnd();
  }
}
