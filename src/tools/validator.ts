import type { ToolParameters } from "./types.js";

export function parseArguments(rawArgs: string, schema: ToolParameters) {

    let parsed: unknown;
    try {
      parsed = JSON.parse(rawArgs);
    } catch {
      return {
        success: false as const,
        error: { code: "INVALID_JSON", message: "工具参数不是合法的 JSON" },
      };
    }
  
    if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) {
      return {
        success: false as const,
        error: { code: "INVALID_ARGUMENTS", message: "工具参数必须是对象" },
      };
    }
  
    const fields = parsed as Record<string, unknown>;
    const args: Record<string, string> = {};
    for (const key of schema.required) {
      if (!Object.hasOwn(fields, key)) {
        return {
          success: false as const,
          error: { code: "INVALID_ARGUMENTS", message: `缺少参数 ${key}` },
        };
      }
    }
  
    for (const [key, spec] of Object.entries(schema.properties)) {
      if (!Object.hasOwn(fields, key)) continue;
      const value = fields[key];
  
      if (spec.type === "integer") {
        if (typeof value !== "number" || !Number.isSafeInteger(value)) {
          return {
            success: false as const,
            error: { code: "INVALID_ARGUMENTS", message: `参数 ${key} 应为安全整数` },
          };
        }
        if (spec.minimum !== undefined && value < spec.minimum) {
          return {
            success: false as const,
            error: { code: "INVALID_ARGUMENTS", message: `参数 ${key} 过小` },
          };
        }
        if (spec.maximum !== undefined && value > spec.maximum) {
          return {
            success: false as const,
            error: { code: "INVALID_ARGUMENTS", message: `参数 ${key} 过大` },
          };
        }
      } else if (typeof value !== "string") {
        return {
          success: false as const,
          error: { code: "INVALID_ARGUMENTS", message: `参数 ${key} 应为字符串` },
        };
      }
  
      args[key] = String(value);
    }
  
    return { success: true as const, args };
  }