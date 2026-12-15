# minicode

minicode 是一个用 TypeScript 从零实现的命令行编程助手，适合用来学习模型如何调用工具、观察执行结果并决定下一步行动。程序从 [src/main.ts](./src/main.ts) 启动，核心循环在 [src/agent/agent.ts](./src/agent/agent.ts)。

重构前的[单文件版本](./examples/single-file/coding_agent_from_scratch.ts)和[配套日志模块](./examples/single-file/logger.ts)保存在 `examples/single-file/`，方便对照学习。配置好密钥后，可在项目根目录运行 `npx tsx examples/single-file/coding_agent_from_scratch.ts` 启动旧版。`npm start` 仍然启动模块化版本。

**第一次读 TypeScript？** 配置密钥并跑通 `npm start` 后，可打开[零基础代码导览](./READING.md)。

## 学习路线

| 阶段 | 功能 | 主要学习内容 | 状态 |
| --- | --- | --- | --- |
| 01 | 基础 LLM 对话 | API、消息结构、多轮对话 | ✅ 已完成 |
| 02 | Function Calling | Tool Schema、工具注册与调用 | ✅ 已完成 |
| 03 | ReAct 循环 | 自主决策与工具反馈 | ✅ 已完成 |
| 04 | 代码验证工具 | 命令执行、验证闭环 | ✅ 基础完成 |
| 05 | 异常恢复与自主纠错 | 错误反馈、执行器、循环控制 | ✅ 基础完成 |
| 06 | 文件操作安全与权限确认 | 工作目录限制、操作授权、Diff 预览 | ✅ 基础完成 |
| 06.5 | 工具框架优化 | 参数校验、审批流程、单文件删除、检查配置 | ✅ 基础完成 |
| 06.6 | 终端输出与交互 | 日志摘要、Diff 折叠、等待动画 | ✅ 前三项完成 |
| 07 | 代码搜索工具 | Glob、Grep、按行读取文件 | ✅ 基础完成 |
| 08 | [流式输出与终端交互](./docs/superpowers/plans/2026-12-14-streaming.md) | 流式预览、工具状态展示、任务中断 | ✅ 基础完成 |
| 09 | [MCP 工具扩展](./docs/superpowers/plans/2026-12-15-mcp-tools.md) | 连接本地服务、发现与注册工具、调用与取消 | 下一步 |
| 10 | SubAgent | 任务委派、独立会话、工具权限与结果汇总 | 待实现 |
| 11 | Skill | 发现 `SKILL.md`、按需加载指令、复用任务流程 | 待实现 |
| 12 | 任务规划与 TodoList | 任务拆解、进度追踪 | 待实现 |
| 13 | [上下文管理](./docs/superpowers/plans/2026-12-14-context-management.md) | Token 统计、上下文压缩 | 待实现 |
| 14 | 会话持久化 | 历史记录、恢复会话 | 待实现 |
| 15 | 项目级指令 | AGENTS.md、项目上下文注入 | 待实现 |

**近期验收目标**

- **09 MCP**　接入一个本地只读示例服务。模型能发现并调用工具，取消调用或断开服务后，内置工具仍可使用。参见[逐项需求与验收](./docs/superpowers/specs/2026-12-15-mcp-tools-design.md)和[实施计划](./docs/superpowers/plans/2026-12-15-mcp-tools.md)。
- **10 SubAgent**　主 Agent 能把一次代码检索交给只有指定只读工具的子 Agent。子 Agent 独立保存对话，向主 Agent 返回结论和文件位置。主任务取消时，子任务也停止。
- **11 Skill**　用一份 `SKILL.md` 描述代码审查流程。用户指定该技能时加载正文，执行时沿用当前 Agent 的工具权限。

> **运行前请注意**
>
> 文件工具限制在当前工作区内。读取的文件内容和检查输出可能随对话发送给 DeepSeek，文件名规则无法识别源码中硬编码的密钥。请只在可信的项目中运行。检查命令仍以当前用户权限运行，文件工具的路径规则无法隔离子进程。

## 快速开始

准备好 Node.js、npm 和 DeepSeek API 密钥，在项目根目录执行以下命令。

```sh
npm ci
```

参考 [.env.example](./.env.example)，在项目根目录新建或编辑 `.env`，将占位文本替换为自己的密钥。程序只使用 `DEEPSEEK_API_KEY`，缺失或仅含空白时会停止启动。请勿将 `.env` 提交到版本库。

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

终端默认显示模型回答、当前步数、工具名和执行状态。执行任务时按 `Ctrl+C` 取消本轮，已完成的操作不会回滚。检查命令只能保证终止直接子进程。等 `You:` 再次出现后可以继续追问，空闲时按 `Ctrl+C` 结束会话。对话记录只保存在当前进程的内存中。

安装依赖后，可以离线检查 TypeScript 类型并运行自动化测试，无需配置真实密钥。

```sh
npm run typecheck
npm test
```

## 选择工作区与创建目录

在 Minicode 根目录运行下列命令即可打开一个项目。路径可以是绝对路径，也可以相对于启动目录。启动时会自动创建缺少的工作区目录，并在 `You:` 上方显示实际路径。

```sh
npm start -- --workspace "./workspaces/我的网站"
```

要把某个目录设为默认工作区，可以在 Minicode 的 `.env` 中加入这一行，以后直接运行 `npm start`。

```dotenv
MINICODE_WORKSPACE=./workspaces/我的网站
```

命令行的 `--workspace` 优先于 `MINICODE_WORKSPACE`。两者都没有设置时，使用启动目录。每次会话使用一个工作区，切换项目需要退出后重新启动。启动时仍从 Minicode 的 `.env` 加载密钥和日志设置。文件工具、项目配置 `minicode.config.json` 和检查命令的工作目录都跟随选中的项目。

例如，在 `You:` 后输入以下请求。

```text
创建空目录 assets/images，再新建 src/pages/index.html，页面标题写“你好”。
```

助手可以用 `create_directory` 一次创建多级空目录。新建文件时可以直接调用 `edit_file`，预览会列出需要补建的父目录，批准后才会创建。按 `A` 可以同时授权本轮的建目录和文件编辑。已有目录保持不变，遇到同名文件会报错。将 `create_directory` 加入 `disabledTools` 后，新建文件也只能写入已有目录。

## 终端日志

默认使用非流式请求。在 `.env` 中设置 `MINICODE_STREAM=1` 并重启，可开启单行流式预览。交互终端每 100 毫秒刷新等待时间或最近一段正文。收到工具分片后切换为工具准备状态，只有在响应完整且校验通过后才执行工具。正式回答只显示一次。完成、出错或取消时清除临时行。输出重定向、终端宽度不足 30 列或 `TERM=dumb` 时不显示动画或预览。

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

如果需要查看模型响应的摘要，在 `.env` 中设置以下开关并重启。

```dotenv
MINICODE_LOG_LLM_RESPONSE=1
```

设为 `1` 时，每次响应只额外打印一行摘要，包含正文字数、前三个工具名及参数长度，超过三个时标出剩余次数。摘要不打印正文、推理内容和工具参数原文。`Assistant` 仍显示本轮最终回答。设为 `0` 或不设置即可关闭响应日志。

排查模型输出时可临时设为 `MINICODE_LOG_LLM_RESPONSE=full`。非流式打印原始响应，流式打印分片组装后的响应，正文会同时出现在 JSON 和 `Assistant` 中。终端仅对多行回答中连续重复的不同长度长片段做显示折叠，含代码围栏或缩进代码的回答保留原样。折叠不会修改会话记录或工具参数。

完整响应可能包含推理字段、工具参数和代码。分享终端记录前请检查敏感信息。设置 `NO_COLOR=1` 可关闭颜色。

## 一轮对话如何运行

从 [runCodingAgentLoop()](./src/cli/repl.ts) 开始阅读源码。它负责接收用户输入、维护对话记录，再由 [runAgentTurn()](./src/agent/agent.ts) 处理当前任务中的多次模型调用。

1. 将用户输入追加到 `conversation`。首次对话时，消息列表中已经包含 `SYSTEM_PROMPT` 和 `ERROR_RECOVERY_PROMPT`。
2. `agent.ts` 直接调用 `executeLlmCall()`，通过 OpenAI SDK 请求 DeepSeek。当前代码指定的模型是 `deepseek-flash`，工具描述由 `buildOpenAITools()` 根据 `TOOL_REGISTRY` 生成。
3. 如果模型返回 `tool_calls`，程序先保存这条助手消息，再按顺序执行每个工具。
4. 每个结果都以 `role: "tool"` 写回对话，通过 `tool_call_id` 关联原始调用。通常程序带着这些结果回到第 2 步。若用户拒绝授权，程序补齐同批剩余调用的取消结果并结束本轮。
5. 如果模型没有请求工具，程序显示并保存回答，等待下一次用户输入。

## 内置工具

| 工具 | 参数 | 行为 |
| --- | --- | --- |
| `list_files` | `path` | 列出指定目录的直接子项及类型 |
| `create_directory` | `path` | 创建工作区内的空目录，支持多级路径 |
| `read_file` | `filename`、可选 `start_line`、`end_line` | 行号从 1 开始，包含两端。省略范围时读取全文 |
| `glob` | `path`、`pattern` | 按相对搜索目录的模式查找文件，最多返回 100 个工作区相对路径 |
| `grep` | `path`、`pattern` | 区分大小写的单行文本搜索，最多返回 50 条，跳过超过 1 MiB、含空字节或非 UTF-8 的文件 |
| `edit_file` | `path`、`old_str`、`new_str` | 替换首个匹配项。`old_str` 为空时会新建文件或覆盖整个已有文件，新建时可补齐父目录 |
| `delete_file` | `path` | 预览并确认后永久删除单个 UTF-8 文本文件，不进入回收站 |
| `run_check` | `check` | 执行预设检查，返回退出码、标准输出和标准错误 |

### 配置项目工具

程序启动时读取工作区根目录的 [minicode.config.json](./minicode.config.json)，修改后重启生效。`disabledTools` 中的工具会从模型可见列表和本地执行器同时移除。程序内部还可用 `unregisterTool(name)` 注销当前进程中的工具，模型不能自行调用这个管理函数。

例如，下面的完整配置会停用删除工具，保留类型检查，新增一个带参数的本地脚本检查。请把示例路径换成项目中已有的可信脚本。

```json
{
  "disabledTools": ["delete_file"],
  "checks": {
    "types": {
      "preset": "typecheck",
      "description": "检查 TypeScript 类型"
    },
    "smoke": {
      "script": "scripts/smoke.ts",
      "args": ["--quick"],
      "description": "运行快速检查"
    }
  }
}
```

`checks` 的键就是模型能选择的检查名。模型只传 `{"check":"smoke"}`，程序根据配置生成选项、说明和实际命令。删除某个配置项即可撤下该检查。没有配置文件或 `checks` 为空时，程序不注册 `run_check`。

`preset: "typecheck"` 只运行项目依赖中的 TypeScript 编译器并传入 `--noEmit`，不能附加脚本或额外参数。自定义 `script` 由 Node.js 运行，TypeScript 脚本自动加载 `tsx`。可选的 `args` 是字符串数组，每项按独立参数传递，不解析 Shell 命令。自定义脚本始终需要确认，即使检查名叫 `tsc`。

`run_check` 直接启动本地 Node.js 子进程。默认限时 30 秒，包含等待输出管道关闭的时间。超时或取消时，程序会终止仍在运行的直接子进程，关闭本端输出管道。脚本另行启动的后代进程可能继续运行。标准输出和标准错误各自只保留最后 8,000 个字符。

仓库随附的配置包含以下两项。

| 检查名 | 实际命令 | 用途 |
| --- | --- | --- |
| `tsc` | `node node_modules/typescript/bin/tsc --noEmit` | 按 [tsconfig.json](./tsconfig.json) 检查项目类型，不生成 JavaScript 文件 |
| `run_hello` | `node --import tsx hello.ts` | 非交互运行本地练习脚本，使用前需确认项目根目录存在可信的 `hello.ts` |

系统提示词要求助手在改动代码后调用 `run_check`。程序目前没有强制执行这一步，确认修改结果时请查看实际检查命令和退出码。

## 权限与确认

| 处理方式 | 操作 |
| --- | --- |
| 自动允许 | 读取工作区内的普通文件、列出普通目录、执行固定的 `typecheck` 预设 |
| 可按本轮授权 | 创建目录、新建文件、替换文本、覆盖整个文件 |
| 每次询问 | 永久删除文件、运行自定义脚本 |
| 直接拒绝 | 文件工具访问工作区外、敏感路径、符号链接、目录联接或多重硬链接文件，修改或删除 `node_modules` 中的文件，删除目录，运行未授权的检查 |

敏感路径包括 `.git`、`.ssh`、`.aws`、`.env`、`.env.*`、`.npmrc` 和部分私钥文件。`.env.example` 作为模板允许读取，请勿在其中填写真实密钥。

文件预览标出增删行数及行号，最多显示 15 行代码，长行会按终端宽度截短。局部编辑和整份覆盖都按行比较，每处改动前后各保留最多 3 行上下文。比较超时或差异过大时，会标明按整份替换统计。

遇到折叠或截短的预览，在审批菜单按 `D` 可展开完整改动。展开后仍需选择是否批准，默认选中拒绝。预览折叠只影响显示，文件写入和内容复查始终使用完整数据。

想一次批准整条请求里的改动，在创建目录或编辑文件的确认菜单按 `A`。本轮后续步骤可以在工作区内创建目录、新建文件、编辑或整份覆盖其他文件，每次写文件仍会显示改动预览。再次输入新消息后，需要重新授权。删除文件和运行自定义脚本始终单独确认。

只想批准当前操作时按 `Y`。按 `N` 或 `Esc` 拒绝，也可以用 `↑`、`↓` 选择后按回车。默认选中拒绝。缺少交互终端时，需要确认的操作会自动取消。拒绝会停止本轮任务，之前完成的操作不会回滚。

编辑、覆盖和删除仅适用于不含空字节的 UTF-8 文本文件。审批前程序读取原文并记录文件标识及状态变更时间，操作前再次检查路径、文件标识、状态变更时间与完整原文。即使同名替换文件内容相同，也需要重新审批。新建使用独占创建，目标已存在时不会覆盖。

自定义检查会复查入口脚本。检查进程仅继承运行所需的部分环境变量，仍可自行读取磁盘上的文件。运行前请确认脚本和依赖可信。

## 异常恢复与执行边界

`executeToolCall()` 校验工具名、JSON 格式和必填参数。它用 `ToolResult` 返回成功数据或结构化错误。比如 `read_file` 找不到文件时，模型会收到 `FILE_NOT_FOUND`，可以调用 `list_files` 核对路径后重试。具体如何恢复由模型决定。

- `edit_file` 缺少 `old_str` 时返回 `INVALID_ARGUMENTS`。明确传入空字符串仍会新建或覆盖文件。匹配失败时返回 `TEXT_NOT_FOUND`，原文件保持不变。
- `run_check` 收到非零退出码时返回 `CHECK_FAILED` 和检查输出，超时则返回 `TIMEOUT`。
- 每次用户输入最多触发 20 步模型决策（`MAX_STEPS`）。同一步可以执行多个工具。达到上限或模型请求失败时，程序保留对话并等待下一次输入，已写入的文件不会自动回滚。
