import * as path from "node:path";

const blockedDirectories = new Set([".git", ".ssh", ".aws"]);
const sensitiveFiles = new Set([".env", ".npmrc", "id_rsa", "id_ed25519"]);

export function isSensitivePathname(name: string): boolean {
  return name.toLowerCase().split(path.sep).some(part =>
    blockedDirectories.has(part) ||
    sensitiveFiles.has(part) ||
    (part.startsWith(".env.") && part !== ".env.example") ||
    /\.(pem|key|p12|pfx)$/.test(part)
  );
}

export function checkPathParts(relative: string, writing: boolean): string | undefined {
  if (isSensitivePathname(relative)) return "禁止访问敏感路径";
  for (const part of relative.split(path.sep)) {
    if (writing && part.toLowerCase() === "node_modules") return "禁止修改项目依赖";
    if (process.platform === "win32" && (
      /[<>:"|?*\x00-\x1f]|[. ]$/.test(part) || /^(con|prn|aux|nul|com\d|lpt\d)(\.|$)/i.test(part)
    )) return "不支持该 Windows 路径";
  }
}
