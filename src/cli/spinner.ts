import { stdout } from "node:process";

const frames = "⠋⠙⠹⠸⠼⠴⠦⠧⠇⠏";

export async function withModelSpinner<Result>(
  request: () => Promise<Result>,
  output: { isTTY: boolean; columns: number; write(text: string): boolean } = stdout,
): Promise<Result> {
  if (!output.isTTY || process.env.TERM === "dumb" || !(output.columns >= 30)) return request();

  const start = performance.now();
  let frame = 0;
  const timer = setInterval(() => {
    if (output.columns < 30) return;
    const seconds = ((performance.now() - start) / 1000).toFixed(1);
    output.write(`\r\x1b[2K${frames[frame % frames.length]} 等待模型响应… ${seconds}s`);
    frame++;
  }, 100);
  try {
    return await request();
  } finally {
    clearInterval(timer);
    if (frame > 0) output.write("\r\x1b[2K");
  }
}
