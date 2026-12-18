/**
 * MCP 工具输入模式：别名生成、模式白名单收紧、Ajv 编译与运行时参数解析。
 * 注册阶段走 compileInput；调用阶段走返回对象上的 parse。
 */
import { createHash } from "node:crypto";
import { Buffer } from "node:buffer";
import { Ajv2020 } from "ajv/dist/2020.js";
import { toolFailure } from "../tools/errors.js";
import type { ToolFailure } from "../tools/types.js";

/** 模型侧工具别名最长字符数（默认 mcp__服务__原名） */
const MAX_ALIAS_LENGTH = 64;
/** 编译后 parameters 的 UTF-8 字节上限 */
const MAX_SCHEMA_BYTES = 8192;
/** 模型传来的参数 JSON（及再压缩后）字节上限 */
const MAX_ARGS_BYTES = 8192;
/** 模式 / 参数值允许的最大嵌套深度 */
const MAX_DEPTH = 5;
/** 整棵模式累计属性个数上限 */
const MAX_PROPERTIES = 32;
/** title / description 清理后最多保留的 Unicode 码点数 */
const MAX_DESCRIPTION = 256;
/** 根节点目前唯一接受的 $schema；省略也可以。Draft-07 等见 09.9 计划 */
const SCHEMA_2020 = "https://json-schema.org/draft/2020-12/schema";
/** 禁止作为属性名，避免原型污染 */
const DANGEROUS_KEYS = new Set(["__proto__", "prototype", "constructor"]);

/** 严格模式：不强制类型、不填默认值、不删多余字段 */
const ajv = new Ajv2020({
  strict: true,
  allErrors: false,
  coerceTypes: false,
  useDefaults: false,
  removeAdditional: false,
  ownProperties: true,
});

/** 编译后的输入：给模型看的 parameters，以及解析模型传来的 JSON 字符串 */
export type CompiledInput = {
  parameters: Record<string, unknown>;
  parse(rawArgs: string): { success: true; args: Record<string, unknown> } | ToolFailure;
};

/** 模式不被支持时抛出；注册侧通常捕获后跳过该工具并上报诊断 */
export class SchemaUnsupportedError extends Error {
  readonly code = "MCP_SCHEMA_UNSUPPORTED";
  constructor(message: string) {
    super(message);
    this.name = "SchemaUnsupportedError";
  }
}

/**
 * 默认别名 mcp__服务__原名。
 * 原名含点，或整个别名超过 64 字符时，改用原名的 sha256 前 24 位，避免模型侧名称不合法。
 */
export function toolAlias(serverId: string, rawName: string): string {
  const plain = `mcp__${serverId}__${rawName}`;
  if (rawName.includes(".") || plain.length > MAX_ALIAS_LENGTH) {
    const digest = createHash("sha256").update(rawName).digest("hex").slice(0, 24);
    return `mcp__${serverId}__h_${digest}`;
  }
  return plain;
}

/** 普通对象（排除 null、数组、带异常原型的值） */
function isPlainObject(value: unknown): value is Record<string, unknown> {
  if (typeof value !== "object" || value === null || Array.isArray(value)) return false;
  const proto = Object.getPrototypeOf(value);
  return proto === Object.prototype || proto === null;
}

/** 按 Unicode 码点拆分，截断说明文字时不会拆坏代理对 */
function codePoints(text: string): string[] {
  return Array.from(text);
}

/**
 * 清理 title / description：去掉控制字符，按码点截到上限。
 * undefined 原样返回；非字符串抛 SchemaUnsupportedError。
 */
function sanitizeText(value: unknown): string | undefined {
  if (value === undefined) return undefined;
  if (typeof value !== "string") throw new SchemaUnsupportedError("说明必须是字符串");
  const cleaned = value.replace(/[\u0000-\u001F\u007F]/g, "");
  return codePoints(cleaned).slice(0, MAX_DESCRIPTION).join("");
}

/** 属性名不得落在 DANGEROUS_KEYS */
function assertSafeKey(key: string): void {
  if (DANGEROUS_KEYS.has(key)) throw new SchemaUnsupportedError("属性名不受支持");
}

/** 遍历整棵模式时累计已见属性数 */
type WalkState = { properties: number };

/**
 * 递归把外部 JSON Schema 节点收成白名单子集。
 * isRoot 为真时额外检查 $schema 与根 type === "object"。
 */
function normalizeNode(raw: unknown, depth: number, state: WalkState, isRoot: boolean): Record<string, unknown> {
  if (depth > MAX_DEPTH) throw new SchemaUnsupportedError("模式嵌套超过 5 层");
  if (!isPlainObject(raw)) throw new SchemaUnsupportedError("模式节点必须是对象");
  if (Array.isArray(raw.type) || typeof raw.type !== "string") {
    throw new SchemaUnsupportedError("每个节点必须有单一 type");
  }

  if (isRoot) {
    if (raw.$schema !== undefined && raw.$schema !== SCHEMA_2020) {
      throw new SchemaUnsupportedError("仅支持 JSON Schema 2020-12");
    }
    if (raw.type !== "object") throw new SchemaUnsupportedError("输入根必须是 object");
  }

  const type = raw.type;
  const allowed = allowedKeys(type, isRoot);
  for (const key of Object.keys(raw)) {
    if (!allowed.has(key)) throw new SchemaUnsupportedError("模式含不受支持的关键字");
  }

  const description = sanitizeText(raw.description);
  const title = sanitizeText(raw.title);
  const node: Record<string, unknown> = { type };
  if (title !== undefined) node.title = title;
  if (description !== undefined) node.description = description;

  if (type === "object") return normalizeObject(raw, node, depth, state);
  if (type === "array") return normalizeArray(raw, node, depth, state);
  if (type === "string" || type === "number" || type === "integer" || type === "boolean") {
    return normalizeScalar(raw, node, type);
  }
  throw new SchemaUnsupportedError("不支持的 type");
}

/** 按 type（及是否根节点）返回允许出现的关键字集合 */
function allowedKeys(type: string, isRoot: boolean): Set<string> {
  const common = ["type", "title", "description"];
  if (isRoot) common.push("$schema");
  if (type === "object") return new Set([...common, "properties", "required", "additionalProperties"]);
  if (type === "array") return new Set([...common, "items", "minItems", "maxItems"]);
  if (type === "string") return new Set([...common, "minLength", "maxLength", "enum"]);
  if (type === "number" || type === "integer") return new Set([...common, "minimum", "maximum", "enum"]);
  if (type === "boolean") return new Set([...common, "enum"]);
  return new Set(common);
}

/**
 * object：规范化 properties / required；
 * additionalProperties 只能是 false 或省略（省略时写成 false）。
 */
function normalizeObject(
  raw: Record<string, unknown>,
  node: Record<string, unknown>,
  depth: number,
  state: WalkState,
): Record<string, unknown> {
  const source = raw.properties === undefined ? {} : raw.properties;
  if (!isPlainObject(source)) throw new SchemaUnsupportedError("properties 必须是对象");
  const properties: Record<string, unknown> = {};
  for (const [key, child] of Object.entries(source)) {
    assertSafeKey(key);
    state.properties += 1;
    if (state.properties > MAX_PROPERTIES) throw new SchemaUnsupportedError("属性数量超过 32");
    properties[key] = normalizeNode(child, depth + 1, state, false);
  }
  node.properties = properties;

  const requiredSource = raw.required === undefined ? [] : raw.required;
  if (!Array.isArray(requiredSource) || requiredSource.some(item => typeof item !== "string")) {
    throw new SchemaUnsupportedError("required 必须是字符串数组");
  }
  for (const name of requiredSource) {
    if (!Object.hasOwn(properties, name)) throw new SchemaUnsupportedError("required 引用了未声明的属性");
  }
  node.required = [...requiredSource];

  if (raw.additionalProperties === undefined || raw.additionalProperties === false) {
    node.additionalProperties = false;
  } else {
    throw new SchemaUnsupportedError("不允许开放对象或 additionalProperties 模式");
  }
  return node;
}

/** array：必须有单一 items 对象模式；可选 minItems / maxItems */
function normalizeArray(
  raw: Record<string, unknown>,
  node: Record<string, unknown>,
  depth: number,
  state: WalkState,
): Record<string, unknown> {
  if (!isPlainObject(raw.items)) throw new SchemaUnsupportedError("数组必须有单一 items 模式");
  node.items = normalizeNode(raw.items, depth + 1, state, false);
  if (raw.minItems !== undefined) node.minItems = expectCount(raw.minItems, "minItems");
  if (raw.maxItems !== undefined) node.maxItems = expectCount(raw.maxItems, "maxItems");
  return node;
}

/** 校验并返回非负安全整数（长度 / 元素个数类约束） */
function expectCount(value: unknown, label: string): number {
  if (typeof value !== "number" || !Number.isSafeInteger(value) || value < 0) {
    throw new SchemaUnsupportedError(`${label} 必须是非负安全整数`);
  }
  return value;
}

/** string / number / integer / boolean：抄入边界与同类型 enum */
function normalizeScalar(
  raw: Record<string, unknown>,
  node: Record<string, unknown>,
  type: string,
): Record<string, unknown> {
  if (type === "string") {
    if (raw.minLength !== undefined) node.minLength = expectCount(raw.minLength, "minLength");
    if (raw.maxLength !== undefined) node.maxLength = expectCount(raw.maxLength, "maxLength");
  }
  if (type === "number" || type === "integer") {
    if (raw.minimum !== undefined) node.minimum = expectFinite(raw.minimum, "minimum");
    if (raw.maximum !== undefined) node.maximum = expectFinite(raw.maximum, "maximum");
  }
  if (raw.enum !== undefined) node.enum = expectEnum(raw.enum, type);
  return node;
}

/** 校验并返回有限数（minimum / maximum） */
function expectFinite(value: unknown, label: string): number {
  if (typeof value !== "number" || !Number.isFinite(value)) {
    throw new SchemaUnsupportedError(`${label} 必须是有限数`);
  }
  return value;
}

/** enum 须非空，且每一项与节点 type 一致；返回拷贝数组 */
function expectEnum(value: unknown, type: string): unknown[] {
  if (!Array.isArray(value) || value.length === 0) throw new SchemaUnsupportedError("enum 必须是非空数组");
  for (const item of value) {
    if (type === "string" && typeof item !== "string") throw new SchemaUnsupportedError("enum 类型不一致");
    if ((type === "number" || type === "integer") && typeof item !== "number") {
      throw new SchemaUnsupportedError("enum 类型不一致");
    }
    if (type === "integer" && !Number.isSafeInteger(item as number)) {
      throw new SchemaUnsupportedError("enum 类型不一致");
    }
    if (type === "boolean" && typeof item !== "boolean") throw new SchemaUnsupportedError("enum 类型不一致");
  }
  return [...value];
}

/**
 * Ajv 之前的参数形状检查：深度、有限数、安全整数、空字节、孤立代理项。
 * 有问题返回中文原因；通过返回 undefined。
 */
function checkValue(value: unknown, depth: number): string | undefined {
  if (depth > MAX_DEPTH) return "嵌套超过 5 层";
  if (typeof value === "number") {
    if (!Number.isFinite(value)) return "非有限数";
    if (Number.isInteger(value) && !Number.isSafeInteger(value)) return "不安全整数";
    return undefined;
  }
  if (typeof value === "string") {
    if (value.includes("\0")) return "空字节";
    for (const char of value) {
      const code = char.codePointAt(0) ?? 0;
      if (code >= 0xd800 && code <= 0xdfff) return "孤立代理项";
    }
    return undefined;
  }
  if (Array.isArray(value)) {
    for (const item of value) {
      const reason = checkValue(item, depth + 1);
      if (reason) return reason;
    }
    return undefined;
  }
  if (isPlainObject(value)) {
    for (const [key, child] of Object.entries(value)) {
      if (key.includes("\0")) return "空字节";
      const reason = checkValue(child, depth + 1);
      if (reason) return reason;
    }
  }
  return undefined;
}

/**
 * 把外部 inputSchema 收成白名单子集，并用 Ajv 编译一次。
 * 返回的 parse 在工具真正被调用时解析模型参数。
 */
export function compileInput(raw: unknown): CompiledInput {
  const parameters = normalizeNode(raw, 1, { properties: 0 }, true);
  if (Buffer.byteLength(JSON.stringify(parameters), "utf8") > MAX_SCHEMA_BYTES) {
    throw new SchemaUnsupportedError("模式超过 8192 字节");
  }

  let validate: ReturnType<typeof ajv.compile>;
  try {
    validate = ajv.compile(parameters);
  } catch {
    throw new SchemaUnsupportedError("模式无法编译");
  }

  return {
    parameters,
    /** 字节上限 → JSON.parse → 形状检查 → Ajv；失败返回 ToolFailure */
    parse(rawArgs: string) {
      if (Buffer.byteLength(rawArgs, "utf8") > MAX_ARGS_BYTES) {
        return toolFailure("INVALID_ARGUMENTS", "参数超过 8192 字节");
      }
      let parsed: unknown;
      try {
        parsed = JSON.parse(rawArgs);
      } catch {
        return toolFailure("INVALID_JSON", "工具参数不是合法的 JSON");
      }
      if (!isPlainObject(parsed)) {
        return toolFailure("INVALID_ARGUMENTS", "工具参数必须是对象");
      }
      const shape = checkValue(parsed, 1);
      if (shape) return toolFailure("INVALID_ARGUMENTS", shape);
      const compact = JSON.stringify(parsed);
      if (Buffer.byteLength(compact, "utf8") > MAX_ARGS_BYTES) {
        return toolFailure("INVALID_ARGUMENTS", "参数超过 8192 字节");
      }
      if (!validate(parsed)) {
        const issue = validate.errors?.[0];
        return toolFailure("INVALID_ARGUMENTS", "参数不符合模式", {
          path: issue?.instancePath ?? "",
          keyword: issue?.keyword ?? "invalid",
        });
      }
      return { success: true, args: parsed };
    },
  };
}
