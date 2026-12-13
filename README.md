# minicode

minicode 是一个用 TypeScript 从零实现的命令行编程助手，适合用来学习模型如何调用工具、观察执行结果并决定下一步行动。核心逻辑集中在 [coding_agent_from_scratch.ts](./coding_agent_from_scratch.ts)，包括多轮对话、函数调用（Function Calling）和 ReAct 循环。

## 学习路线

| 阶段 | 功能 | 主要学习内容 | 状态 |
| --- | --- | --- | --- |
| 01 | 基础 LLM 对话 | API、消息结构、多轮对话 | ✅ 已完成 |
| 02 | Function Calling | Tool Schema、工具注册与调用 | ✅ 已完成 |
| 03 | ReAct 循环 | 自主决策与工具反馈 | ✅ 已完成 |
| 04 | 代码验证工具 | 命令执行、验证闭环 | ✅ 基础完成 |
| 05 | 异常恢复与自主纠错 | 错误反馈、执行器、循环控制 | ✅ 基础完成 |
| 06 | 文件操作安全与权限确认 | 工作目录限制、操作授权、Diff 预览 | ⭐ 建议下一步 |
| 07 | 代码搜索工具 | Glob、Grep、按行读取文件 | 待实现 |
| 08 | 流式输出与终端交互 | Streaming、工具状态展示、任务中断 | 待实现 |
| 09 | 任务规划与 TodoList | 任务拆解、进度追踪 | 待实现 |
| 10 | 上下文管理 | Token 统计、上下文压缩 | 待实现 |
| 11 | 会话持久化 | 历史记录、恢复会话 | 待实现 |
| 12 | 项目级指令 | AGENTS.md、项目上下文注入 | 待实现 |
| 13 | MCP 工具扩展 | 外部工具协议与动态注册 | 待实现 |
| 14 | SubAgent | 上下文隔离、任务委派 | 待实现 |

> **运行前请注意**
>
> 助手可以直接读写当前进程有权访问的文件，路径不限于项目目录，写入前也不会请求确认。工具返回的文件内容会随对话发送给 DeepSeek。请在隔离的练习环境中运行，避免让助手接触密钥或敏感文件。

## 快速开始

准备好 Node.js、npm 和 DeepSeek API 密钥，在项目根目录执行以下命令。

```sh
npm ci
```

在项目根目录新建或编辑 `.env`，将占位文本替换为自己的密钥。如果使用 [.env.example](./.env.example) 作为模板，请将其中的 `OPENAI_API_KEY` 改为源码读取的 `DEEPSEEK_API_KEY`。请勿将 `.env` 提交到版本库。

```dotenv
DEEPSEEK_API_KEY=你的密钥
```

启动命令行助手。

```sh
npm start
```

看到 `You:` 后，可以先试一个只读任务。

```text
请只读取 package.json，解释 npm start 会执行哪个文件，以及它如何运行 TypeScript。不要修改文件。
```

终端默认显示模型回答、当前步数、工具名和执行状态。等 `You:` 再次出现后可以继续追问，按 `Ctrl+C` 结束会话。对话记录只保存在当前进程的内存中。

学习函数调用时，可以在 `.env` 中设置 `MINICODE_DEBUG=1` 并重启，查看模型返回的完整 JSON 和工具结果。调试日志可能包含文件内容和工具参数，请避免分享敏感信息。

如果只想检查 TypeScript 类型，无需配置密钥。安装依赖后单独运行以下命令即可。

```sh
npx tsc --noEmit
```

## 一轮对话如何运行

从 `runCodingAgentLoop()` 开始阅读源码。它负责接收用户输入、维护对话记录，再由 `runAgentTurn()` 处理当前任务中的多次模型调用。

1. 将用户输入追加到 `conversation`。首次对话时，消息列表中已经包含 `SYSTEM_PROMPT` 和 `ERROR_RECOVERY_PROMPT`。
2. `executeLlmCall()` 通过 OpenAI SDK 请求 DeepSeek。当前代码指定的模型是 `deepseek-flash`，工具描述由 `buildOpenAITools()` 根据 `TOOL_REGISTRY` 生成。
3. 如果模型返回 `tool_calls`，程序先保存这条助手消息，再按顺序执行每个工具。
4. 每个结果都以 `role: "tool"` 写回对话，通过 `tool_call_id` 关联原始调用。程序带着这些结果回到第 2 步。
5. 如果模型没有请求工具，程序显示并保存回答，等待下一次用户输入。

## 内置工具

| 工具 | 参数 | 行为 |
| --- | --- | --- |
| `list_files` | `path` | 列出指定目录的直接子项及类型 |
| `read_file` | `filename` | 按 UTF-8 读取整个文件 |
| `edit_file` | `path`、`old_str`、`new_str` | 替换首个匹配项。`old_str` 为空时会新建文件或覆盖整个已有文件 |
| `run_check` | `check` | 执行预设检查，返回退出码、标准输出和标准错误 |

`run_check` 直接启动本地 Node.js 子进程。每次检查限时 30 秒，标准输出和标准错误各自只保留最后 8,000 个字符。

| 检查名 | 实际命令 | 用途 |
| --- | --- | --- |
| `tsc` | `node node_modules/typescript/bin/tsc --noEmit` | 按 [tsconfig.json](./tsconfig.json) 检查项目类型，不生成 JavaScript 文件 |
| `run_hello` | `node --import tsx hello.ts` | 非交互运行本地练习脚本，使用前需确认项目根目录存在可信的 `hello.ts` |

系统提示词要求助手在改动代码后调用 `run_check`。程序目前没有强制执行这一步，确认修改结果时请查看实际检查命令和退出码。

## 异常恢复与执行边界

`executeToolCall()` 校验工具名、JSON 格式和必填参数。它用 `ToolResult` 返回成功数据或结构化错误。比如 `read_file` 找不到文件时，模型会收到 `FILE_NOT_FOUND`，可以调用 `list_files` 核对路径后重试。具体如何恢复由模型决定。

- `edit_file` 缺少 `old_str` 时返回 `INVALID_ARGUMENTS`。明确传入空字符串仍会新建或覆盖文件。匹配失败时返回 `TEXT_NOT_FOUND`，原文件保持不变。
- `run_check` 收到非零退出码时返回 `CHECK_FAILED` 和检查输出，超时则返回 `TIMEOUT`。
- 每次用户输入最多触发 20 步模型决策（`MAX_STEPS`）。同一步可以执行多个工具。达到上限或模型请求失败时，程序保留对话并等待下一次输入，已写入的文件不会自动回滚。
