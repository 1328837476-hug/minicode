import { stdin as input, stdout as output } from "node:process";
import { logger } from "./logger.js";

export async function requestPermission(message: string): Promise<boolean> {
  if (!input.isTTY || !output.isTTY || input.readableEnded || input.destroyed) return false;
  let allow = false;
  logger.permission(message);

  const wasRaw = input.isRaw;
  const wasPaused = input.isPaused();
  let finish: (approved: boolean) => void;
  const choice = new Promise<boolean>((resolve) => { finish = resolve; });
  const cancel = () => finish(false);
  const onData = (chunk: Buffer | string) => {
    const key = chunk.toString();
    if (key === "\x1b[A" || key === "\x1b[B" || key === "\x1bOA" || key === "\x1bOB") {
      allow = !allow;
      logger.selection(allow);
    } else if (key === "\r" || key === "\n") {
      finish(allow);
    } else if (key === "y" || key === "Y") {
      finish(true);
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
    const approved = await choice;
    if (approved !== allow) logger.selection(approved);
    return approved;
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
