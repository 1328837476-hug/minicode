import { toolFailure } from "./errors.js";
import type { ToolParameters } from "./types.js";

export function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

export function parseArguments(rawArgs: string, schema: ToolParameters) {
  let parsed: unknown;
  try {
    parsed = JSON.parse(rawArgs);
  } catch {
    return toolFailure("INVALID_JSON", "工具参数不是合法的 JSON");
  }
  if (!isObject(parsed)) {
    return toolFailure("INVALID_ARGUMENTS", "工具参数必须是对象");
  }

  const fields = parsed;
  for (const key of schema.required) {
    if (!Object.hasOwn(fields, key)) return toolFailure("INVALID_ARGUMENTS", `缺少参数 ${key}`);
  }

  const args: Record<string, string> = {};
  for (const [key, spec] of Object.entries(schema.properties)) {
    if (!Object.hasOwn(fields, key)) continue;
    const value = fields[key];
    if (spec.type === "integer") {
      if (typeof value !== "number" || !Number.isSafeInteger(value)) {
        return toolFailure("INVALID_ARGUMENTS", `参数 ${key} 应为安全整数`);
      }
      if (spec.minimum !== undefined && value < spec.minimum) {
        return toolFailure("INVALID_ARGUMENTS", `参数 ${key} 过小`);
      }
      if (spec.maximum !== undefined && value > spec.maximum) {
        return toolFailure("INVALID_ARGUMENTS", `参数 ${key} 过大`);
      }
    } else if (typeof value !== "string") {
      return toolFailure("INVALID_ARGUMENTS", `参数 ${key} 应为字符串`);
    } else if (/[\0\uD800-\uDFFF]/u.test(value)) {
      return toolFailure("INVALID_ARGUMENTS", `参数 ${key} 包含空字节或不完整的 Unicode 字符`);
    }
    args[key] = String(value);
  }
  return { success: true as const, args };
}
