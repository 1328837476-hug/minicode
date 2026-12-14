# minicode

minicode 是一个用 TypeScript 从零实现的命令行编程助手，适合用来学习模型如何调用工具、观察执行结果并决定下一步行动。程序从 [src/main.ts](./src/main.ts) 启动，核心循环在 [src/agent/agent.ts](./src/agent/agent.ts)。

重构前的[单文件版本](./examples/single-file/coding_agent_from_scratch.ts)和[配套日志模块](./examples/single-file/logger.ts)保存在 `examples/single-file/`，方便对照学习。配置好密钥后，可在项目根目录运行 `npx tsx examples/single-file/coding_agent_from_scratch.ts` 启动旧版。`npm start` 仍然启动模块化版本。

**第一次读 TypeScript？** 安装依赖后，在项目根目录运行 `npm run demo`，再打开[零基础代码导览](./READING.md)。演示使用模拟模型和真实的只读工具，无需配置密钥。

## 学习路线

| 阶段 | 功能 | 主要学习内容 | 状态 |
| --- | --- | --- | --- |
| 01 | 基础 LLM 对话 | API、消息结构、多轮对话 | ✅ 已完成 |
| 02 | Function Calling | Tool Schema、工具注册与调用 | ✅ 已完成 |
| 03 | ReAct 循环 | 自主决策与工具反馈 | ✅ 已完成 |
| 04 | 代码验证工具 | 命令执行、验证闭环 | ✅ 基础完成 |
| 05 | 异常恢复与自主纠错 | 错误反馈、执行器、循环控制 | ✅ 基础完成 |
| 06 | 文件操作安全与权限确认 | 工作目录限制、操作授权、Diff 预览 | ✅ 基础完成 |
| 07 | 代码搜索工具 | Glob、Grep、按行读取文件 | ⭐ 建议下一步 |
| 08 | 流式输出与终端交互 | Streaming、工具状态展示、任务中断 | 待实现 |
| 09 | 任务规划与 TodoList | 任务拆解、进度追踪 | 待实现 |
| 10 | 上下文管理 | Token 统计、上下文压缩 | 待实现 |
| 11 | 会话持久化 | 历史记录、恢复会话 | 待实现 |
| 12 | 项目级指令 | AGENTS.md、项目上下文注入 | 待实现 |
| 13 | MCP 工具扩展 | 外部工具协议与动态注册 | 待实现 |
| 14 | SubAgent | 上下文隔离、任务委派 | 待实现 |

> **运行前请注意**
>
> 文件工具限制在启动目录内。读取的文件内容和检查输出可能随对话发送给 DeepSeek，文件名规则无法识别源码中硬编码的密钥。请只在可信的项目中运行。检查命令仍以当前用户权限运行，文件工具的路径规则无法隔离子进程。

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

如果只想检查 TypeScript 类型，无需配置密钥。安装依赖后单独运行以下命令即可。

```sh
npm run typecheck
```

## 终端日志

在 `.env` 中设置 `MINICODE_LOG_LEVEL`，重启后生效。例如，学习工具调用时可以使用详细模式。

```dotenv
MINICODE_LOG_LEVEL=verbose
```

| 级别 | 显示内容 |
| --- | --- |
| `normal`（默认） | 回答、步骤、工具名和目标、执行状态、文件改动预览与授权提示 |
| `verbose` | 另加每次模型请求的耗时、输入与输出 Token 数、工具参数和结果摘要 |
| `debug` | 在详细模式上增加模型名、结束原因和工具调用次数 |

`MINICODE_LOG_LEVEL` 优先于旧配置。未设置新变量时，`MINICODE_DEBUG=1` 使用 `debug`，其他情况使用 `normal`。模型未提供用量时会提示用量不可用。

如果需要查看完整的模型响应，在 `.env` 中单独打开以下开关并重启。

```dotenv
MINICODE_LOG_LLM_RESPONSE=1
```

这个开关适用于所有日志级别，设为 `0` 或不设置即可关闭。开启后，每次模型请求返回时，[logger.ts](./src/cli/logger.ts) 会在 `LLM输出` 和 `LLM输出结束` 之间打印一次 SDK 返回的完整 JSON。一轮任务可能包含多次请求。最终回答会包含在 JSON 的 `content` 中，同时在 `Assistant` 下单独显示一次。

完整响应可能包含推理字段、工具参数和代码。分享终端记录前请检查敏感信息。设置 `NO_COLOR=1` 可关闭颜色。

## 一轮对话如何运行

从 [runCodingAgentLoop()](./src/cli/repl.ts) 开始阅读源码。它负责接收用户输入、维护对话记录，再由 [runAgentTurn()](./src/agent/agent.ts) 处理当前任务中的多次模型调用。

1. 将用户输入追加到 `conversation`。首次对话时，消息列表中已经包含 `SYSTEM_PROMPT` 和 `ERROR_RECOVERY_PROMPT`。
2. `executeLlmCall()` 通过 OpenAI SDK 请求 DeepSeek。当前代码指定的模型是 `deepseek-flash`，工具描述由 `buildOpenAITools()` 根据 `TOOL_REGISTRY` 生成。
3. 如果模型返回 `tool_calls`，程序先保存这条助手消息，再按顺序执行每个工具。
4. 每个结果都以 `role: "tool"` 写回对话，通过 `tool_call_id` 关联原始调用。通常程序带着这些结果回到第 2 步。若用户拒绝授权，程序补齐同批剩余调用的取消结果并结束本轮。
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

## 权限与确认

| 处理方式 | 操作 |
| --- | --- |
| 自动允许 | 读取工作区内的普通文件、列出普通目录、执行 `tsc` |
| 每次询问 | 新建、替换或覆盖文件，以及运行 `hello.ts` |
| 直接拒绝 | 文件工具访问工作区外、敏感路径、符号链接、目录联接或多重硬链接文件，修改 `node_modules`，运行未授权的检查 |

敏感路径包括 `.git`、`.ssh`、`.aws`、`.env`、`.env.*`、`.npmrc` 和部分私钥文件。`.env.example` 作为模板允许读取，请勿在其中填写真实密钥。

编辑前会显示操作类型、目标路径和变更内容。默认选中拒绝。按 `↑` 或 `↓` 切换选项，再按回车确认。`←`、`→` 和其他无关按键不会改变选项或提交决定。也可以按 `Y` 允许一次，按 `N` 或 `Esc` 拒绝。缺少交互终端时，需要确认的操作会自动取消。拒绝会停止本轮任务，之前完成的操作不会回滚。

写入前程序会重新检查路径和原文件内容。新建时如果文件已出现，程序会取消写入。`run_hello` 也会复查入口脚本。检查进程仅继承运行所需的部分环境变量，仍可自行读取磁盘上的文件。运行前请确认脚本和依赖可信。

## 异常恢复与执行边界

`executeToolCall()` 校验工具名、JSON 格式和必填参数。它用 `ToolResult` 返回成功数据或结构化错误。比如 `read_file` 找不到文件时，模型会收到 `FILE_NOT_FOUND`，可以调用 `list_files` 核对路径后重试。具体如何恢复由模型决定。

- `edit_file` 缺少 `old_str` 时返回 `INVALID_ARGUMENTS`。明确传入空字符串仍会新建或覆盖文件。匹配失败时返回 `TEXT_NOT_FOUND`，原文件保持不变。
- `run_check` 收到非零退出码时返回 `CHECK_FAILED` 和检查输出，超时则返回 `TIMEOUT`。
- 每次用户输入最多触发 20 步模型决策（`MAX_STEPS`）。同一步可以执行多个工具。达到上限或模型请求失败时，程序保留对话并等待下一次输入，已写入的文件不会自动回滚。
