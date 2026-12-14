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
): Promise<Exclude<Choice, "details">> {
  const options: Choice[] = isEdit ? ["once", "deny", "turn"] : ["once", "deny"];
  if (expand) {
    const choice = await selectChoice(message, [...options, "details"]);
    if (choice !== "details") return choice;
    expand();
  }
  const choice = await selectChoice(message, options);
  return choice === "details" ? "deny" : choice;
}

async function selectChoice(message: string, options: Choice[]): Promise<Choice> {
  if (!input.isTTY || !output.isTTY || input.readableEnded || input.destroyed) return "deny";
  let selected = options.indexOf("deny");
  logger.permission(message, options.map(option => labels[option]), selected);

  const wasRaw = input.isRaw;
  const wasPaused = input.isPaused();
  let finish: (choice: Choice) => void;
  const choice = new Promise<Choice>((resolve) => { finish = resolve; });
  const cancel = () => finish("deny");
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
    } else if (key === "n" || key === "N" || key === "\x1b" || key === "\x03" || key === "\x04") {
      cancel();
    }
  };

  try {
    input.setRawMode(true);
    input.on("data", onData);
    input.once("end", cancel);
    input.once("close", cancel);
    input.once("error", cancel);
    input.resume();
    const result = await choice;
    if (result !== options[selected]) logger.selection(options.indexOf(result), options.length);
    return result;
  } finally {
    input.off("data", onData);
    input.off("end", cancel);
    input.off("close", cancel);
    input.off("error", cancel);
    if (wasPaused) input.pause();
    if (!input.destroyed) input.setRawMode(wasRaw);
    logger.permissionEnd();
  }
}
