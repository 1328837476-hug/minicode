import { stdout } from "node:process";

const frames = "⠋⠙⠹⠸⠼⠴⠦⠧⠇⠏";

export async function withModelSpinner<Result>(
  request: (visible: boolean) => Promise<Result>,
  output: { isTTY: boolean; columns: number; write(text: string): boolean } = stdout,
  getStatus?: (columns: number) => string | undefined,
): Promise<Result> {
  if (!output.isTTY || process.env.TERM === "dumb" || !(output.columns >= 30)) return request(false);

  const start = performance.now();
  let frame = 0;
  const timer = setInterval(() => {
    if (output.columns < 30) return;
    const label = getStatus?.(output.columns) ?? `等待模型响应… ${((performance.now() - start) / 1000).toFixed(1)}s`;
    output.write(`\r\x1b[2K${frames[frame % frames.length]} ${label}`);
    frame++;
  }, 100);
  try {
    return await request(true);
  } finally {
    clearInterval(timer);
    if (frame > 0) output.write("\r\x1b[2K");
  }
}
