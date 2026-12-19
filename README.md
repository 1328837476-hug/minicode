# minicode

minicode 是一个用 TypeScript 从零构建的终端编程助手，后续尝试拓展为通用 Agent，并通过客户端打造个人 Agent。

项目从单文件 Agent 原型开始，逐步实现多轮对话、工具调用、代码搜索、文件修改、权限审批、检查执行、流式交互和本地 MCP 扩展。当前重点从“让 Agent 能执行任务”转向“让任务具备可验证、可恢复、可持续推进的运行时”。

仓库同时记录代码实现、架构演进、模块 TodoList 和验收过程，适合用来学习一个 AI Coding Agent 如何从原型逐步演化为工程化系统。

[快速开始](#快速开始) · [当前状态](#当前状态) · [模块开发总览](#模块开发总览) · [架构演进](#架构演进) · [当前架构](./docs/architecture.md) · [学习路线](#学习路线)

## 当前状态

**当前在 H00，已复现两个 MCP 问题，下一步定位并发超时。** 更新于 2026-12-18。

| 状态 | 含义 | 当前范围 |
| --- | --- | --- |
| ✅ 已完成 | 代码和测试已经支持，README 可以描述为当前能力 | 01～09.9 基础 CLI、本地 MCP、权限审批、检查执行和流式交互 |
| 🟡 进行中 | 已有实现或验证工作，验收条件尚未完成 | [H00 任务与终端基线](./docs/superpowers/plans/2026-12-18-harness-baseline.md) |
| 📐 已设计 | 已有架构和实施文档，代码尚未交付 | [H01 运行时与终端交互](./docs/superpowers/plans/2026-12-18-runtime-terminal.md)、H02 |
| ⏭️ 后续 | 已进入路线图，尚未开始实施 | H03～H10 |

当前程序以[项目架构与执行时序](./docs/architecture.md)为准。终端交互和 Harness 设计稿可以查看[终端设计](./docs/terminal-design.md)、[离线交互原型](./docs/terminal-preview.html)和[Harness 顶层设计](./docs/harness-design.md)。离线原型使用模拟数据，不能作为功能验收结果。

### 当前 H00 TodoList

- [x] **复现本地服务超时**。类型检查通过。全量测试默认并发时 151/157 通过，6 项 MCP 测试超时。串行时 157/157 通过，超时原因待查。
- [x] **确认第三方服务的接入限制**。当前仅支持随附术语表和本地 Node.js 脚本。`npx`、`uvx` 和 HTTP 配置均在解析时被拒绝，尚未尝试连接。
- [ ] **定位超时**。分别记录子进程启动、握手、工具发现和关闭耗时，比较并发与串行结果。
- [ ] **补齐三个任务**。用术语表对照第三方接入，验证失败测试能经授权修复并通过，验证拒绝写入后原文件不变且同批后续操作停止。
- [ ] **保存终端回放**。逐项核对审批、取消、最终输出和资源释放，确保改造前后可以比较。

三个任务都能独立复跑，且能对照预期与实际结果后，进入 H01。复现命令与测试记录见 [H00 实施计划](./docs/superpowers/plans/2026-12-18-harness-baseline.md)。第三方服务的真实调用在 H03 验收。

## 模块开发总览

状态图例为 ✅ 已完成、🟡 进行中、📐 已设计、⏭️ 后续。每个模块的详细任务按[统一模块清单](./docs/module-checklist.md)验收功能、异常处理与终端交互。

<details>
<summary>第一阶段 · Agent 基础能力（已完成）</summary>

| 模块 | 状态 | TodoList | 架构变化 |
| --- | --- | --- | --- |
| 01 基础 LLM 对话 | ✅ | [x] 请求模型<br>[x] 保存多轮消息 | 从一次请求变为带消息历史的会话 |
| 02 Function Calling | ✅ | [x] 定义 Tool Schema<br>[x] 注册并执行工具 | 模型输出从纯文本扩展为结构化工具调用 |
| 03 ReAct 循环 | ✅ | [x] 读取工具结果<br>[x] 继续模型决策 | 增加 Agent 循环，连接模型决策与工具反馈 |
| 04 代码验证工具 | ✅ | [x] 执行检查<br>[x] 回写退出结果 | 增加外部检查进程和验证闭环 |
| 05 异常恢复与自主纠错 | ✅ | [x] 返回结构化错误<br>[x] 控制循环边界 | 执行器成为错误反馈和重试之间的边界 |

</details>

<details>
<summary>第二阶段 · 编程工具与安全边界（已完成）</summary>

| 模块 | 状态 | TodoList | 架构变化 |
| --- | --- | --- | --- |
| 06 文件操作安全与权限确认 | ✅ | [x] 限制工作区路径<br>[x] Diff 预览与审批 | 文件操作增加路径策略、授权和变更预览 |
| 06.5 工具框架优化 | ✅ | [x] 参数校验<br>[x] 工具注册与撤销 | 工具从分散分支收敛到目录、校验器和执行器 |
| 06.6 终端输出与交互 | ✅ | [x] 日志摘要<br>[x] Diff 折叠与等待动画 | 执行状态与终端展示开始分离 |
| 07 代码搜索工具 | ✅ | [x] Glob 搜索<br>[x] Grep 搜索<br>[x] 按行读取 | 只读搜索工具复用统一路径策略和结果格式 |

</details>

<details>
<summary>第三阶段 · 流式交互与外部工具（已完成）</summary>

| 模块 | 状态 | TodoList | 架构变化 |
| --- | --- | --- | --- |
| 08 流式输出与任务中断 | ✅ | [x] 流式预览<br>[x] 工具状态展示<br>[x] 任务取消 | 模型响应、工具执行和终端临时状态形成事件流 |
| 09 MCP 工具扩展 | ✅ | [x] 启动本地服务<br>[x] 发现并注册工具<br>[x] 调用与取消 | 统一工具目录增加跨进程 MCP 服务作为工具来源 |
| 09.9 MCP 脚本兼容 | ✅ | [x] 基础 Schema 校验<br>[x] 工作区脚本入口<br>[x] 可选工具名单 | MCP 配置增加入口校验、工具筛选和服务边界 |

</details>

<details open>
<summary>H00 · 任务与终端基线（进行中）</summary>

| 模块 | 状态 | TodoList | 架构变化 |
| --- | --- | --- | --- |
| H00 任务与终端基线 | 🟡 | [x] 记录并发超时<br>[ ] 固定三个任务<br>[ ] 保存终端回放 | 从单项测试转为任务、终端和资源释放的共同基线 |

</details>

<details open>
<summary>H01 · 独立运行时与终端交互（已设计，下一步）</summary>

| 模块 | 状态 | TodoList | 架构变化 |
| --- | --- | --- | --- |
| H01 独立运行时与终端交互 | 📐 | [ ] 注入模型、审批和事件接收方<br>[ ] 迁移会话所有权<br>[ ] 统一终端控制器 | 将会话执行核心从 `src/cli/repl.ts` 和终端输出中分离 |

</details>

<details>
<summary>H02～H05 · 权限闭环与第三方工具（已设计或后续）</summary>

| 模块 | 状态 | TodoList | 架构变化 |
| --- | --- | --- | --- |
| H02 权限与验证闭环 | 📐 | [ ] 完成 Diff 和受控检查<br>[ ] 验证拒绝写入<br>[ ] 保存结果证据 | 将授权、修改、检查和验证结果组织成可复跑闭环 |
| H03 第三方 MCP 接入 | ⏭️ | [ ] 接入 `npx`<br>[ ] 接入 `uvx`<br>[ ] 接入 HTTP | MCP 连接从随附本地服务扩展到多种外部服务入口 |
| H04 项目指令与上下文 | ⏭️ | [ ] 读取项目指令<br>[ ] 管理上下文预算<br>[ ] 保留任务约束 | 为模型上下文增加项目来源、作用范围和预算管理 |
| H05 MCP 服务管理 | ⏭️ | [ ] 管理用户级和项目级配置<br>[ ] 支持会话内 `/mcp`<br>[ ] 处理热插拔 | 服务生命周期从启动时配置扩展到会话内管理 |

</details>

<details>
<summary>H06～H10 · 长任务与协作扩展（后续）</summary>

| 模块 | 状态 | TodoList | 架构变化 |
| --- | --- | --- | --- |
| H06 检查点与安全恢复 | ⏭️ | [ ] 保存检查点<br>[ ] 重启后核对工作区<br>[ ] 不自动重放未知操作 | 会话执行扩展为可恢复任务，并区分已知结果与未知副作用 |
| H07 任务计划与完成判定 | ⏭️ | [ ] 管理任务依赖<br>[ ] 识别阻塞步骤<br>[ ] 使旧验证失效 | Agent 从单轮决策扩展为具有依赖和完成条件的任务执行 |
| H08 Skills 与 Hooks | ⏭️ | [ ] 按需加载技能<br>[ ] 接收脱敏事件<br>[ ] 保持外部命令审批 | 在 Agent 周围增加受控指令扩展和事件钩子 |
| H09 只读 SubAgent | ⏭️ | [ ] 创建独立子会话<br>[ ] 继承只读工具边界<br>[ ] 支持父任务取消 | 单 Agent 执行扩展为受权限约束的只读委派 |
| H10 扩展市场与多模型 | ⏭️ | [ ] 展示扩展来源和版本<br>[ ] 导入扩展<br>[ ] 验证第二模型 | 将工具扩展和模型请求接口整理为可分发、可替换的边界 |

</details>

完整依赖、并行关系和各阶段终端画面见 [Harness 完整路线图](./docs/harness-roadmap.md)。H00～H10 的详细实施顺序见[后续开发路线](./docs/harness-roadmap.md)。

## 架构演进

这一节只展开四个关键转折点。每个模块均遵循“解决的问题、TodoList、架构变化、关键文件、验收结果”的记录方式。已完成内容来自当前代码，目标架构会单独标注。

<details>
<summary>01～05 · 从单文件原型到模块化 Agent（已完成）</summary>

### 01～05 · 从单文件原型到模块化 Agent

**解决的问题**

单文件版本把模型请求、ReAct 循环、工具执行和终端交互放在同一个文件中，适合学习起步流程，难以继续扩展工具、安全边界和测试。

**架构变化**

```mermaid
flowchart LR
    userA[用户输入] --> single[coding_agent_from_scratch.ts]
    single --> modelA[模型请求]
    single --> loopA[ReAct 循环]
    single --> toolsA[工具执行]
    single --> outputA[终端输出]
```

```mermaid
flowchart LR
    userB[用户输入] --> repl[src/cli/repl.ts]
    repl --> loopB[src/agent/agent.ts]
    loopB --> llm[src/llm]
    loopB --> executor[src/tools/executor.ts]
    executor --> builtin[src/tools/builtin]
    executor --> security[src/security]
    repl --> outputB[src/cli]
```

| 维度 | 变更前 | 变更后 |
| --- | --- | --- |
| 核心职责 | 单文件同时处理模型、循环、工具和输出 | CLI、Agent、LLM、工具和安全模块分别承担职责 |
| 执行链路 | 直接在一个脚本内调用工具 | `repl` → `agent` → `executor` → 工具实现 |
| 测试方式 | 依赖整段脚本运行 | Agent、工具和 CLI 可以分别测试 |
| 当前状态 | 历史原型保留用于对照 | 模块化版本由 `npm start` 启动 |

**关键文件**

- [src/main.ts](./src/main.ts)
- [src/cli/repl.ts](./src/cli/repl.ts)
- [src/agent/agent.ts](./src/agent/agent.ts)
- [examples/single-file/coding_agent_from_scratch.ts](./examples/single-file/coding_agent_from_scratch.ts)
- [tests/agent/](./tests/agent/)

**验收结果**

模块化 Agent 已落地。单文件版本仍保留，便于对照模块拆分前后的调用链。

</details>

<details>
<summary>06～08 · 从工具调用到安全执行和事件展示（已完成）</summary>

### 06～08 · 从工具调用到安全执行和事件展示

**解决的问题**

工具能够执行以后，需要限制工作区边界、确认写入和脚本运行、展示改动，并让流式输出和取消不改变工具执行结果。

**架构变化**

```mermaid
flowchart LR
    agentC[Agent] --> executorC[工具执行器]
    executorC --> builtinC[内置工具]
    executorC --> checkC[检查进程]
    builtinC --> filesystemC[工作区文件]
```

```mermaid
flowchart LR
    agentD[Agent] --> catalogD[工具目录]
    catalogD --> executorD[工具执行器]
    executorD --> policyD[路径与权限策略]
    policyD --> approvalD[审批与 Diff]
    approvalD --> builtinD[内置工具]
    approvalD --> checkD[受控检查]
    agentD --> eventsD[模型与工具事件]
    eventsD --> cliD[终端展示]
```

| 维度 | 变更前 | 变更后 |
| --- | --- | --- |
| 工具边界 | 工具直接访问文件或进程 | 路径策略、权限审批和入口校验共同约束执行 |
| 状态展示 | 输出工具结果 | 增加流式预览、等待状态、Diff 和取消状态 |
| 执行结果 | 只返回成功或失败 | 返回结构化错误、退出码、输出和取消结果 |
| 测试方式 | 验证单个工具 | 覆盖审批、拒绝、取消、超时和资源释放 |

**关键文件**

- [src/security/](./src/security/)
- [src/tools/approval.ts](./src/tools/approval.ts)
- [src/tools/executor.ts](./src/tools/executor.ts)
- [src/tools/validator.ts](./src/tools/validator.ts)
- [src/cli/model-output.ts](./src/cli/model-output.ts)
- [tests/tools/](./tests/tools/)
- [tests/cli/](./tests/cli/)

**验收结果**

基础权限、Diff 预览、检查执行、流式预览和任务取消已经支持。H02 仍需用固定任务验证修改、检查和拒绝写入的完整闭环。

</details>

<details>
<summary>09 · 从内置工具到本地 MCP 扩展（已完成）</summary>

### 09 · 从内置工具到本地 MCP 扩展

**解决的问题**

Agent 原本只能使用进程内注册的工具。每增加一种外部能力，都需要修改 minicode 的工具实现。

**架构变化**

```mermaid
flowchart LR
    agentE[Agent] --> executorE[工具执行器]
    executorE --> builtinE[内置工具]
```

```mermaid
flowchart LR
    agentF[Agent] --> catalogF[统一工具目录]
    catalogF --> executorF[工具执行器]
    executorF --> builtinF[内置工具]
    executorF --> externalF[外部工具调用]
    externalF --> clientF[MCP Client]
    clientF --> sessionF[MCP Session]
    sessionF --> serverF[本地 MCP Server]
```

| 维度 | 变更前 | 变更后 |
| --- | --- | --- |
| 工具来源 | 进程内置工具 | 内置工具和本地 MCP 服务 |
| 工具注册 | 静态注册 | 服务启动后发现并发布工具 |
| 执行方式 | 进程内调用 | 执行器按工具类型分发到进程内或跨进程调用 |
| 权限控制 | 工具操作审批 | 增加服务启动确认和每次外部调用确认 |
| 故障边界 | Agent 与工具共用进程 | MCP 服务可以超时、断开并被撤下 |

**关键文件**

- [src/mcp/config.ts](./src/mcp/config.ts)
- [src/mcp/session.ts](./src/mcp/session.ts)
- [src/mcp/client.ts](./src/mcp/client.ts)
- [src/tools/catalog.ts](./src/tools/catalog.ts)
- [src/tools/executor.ts](./src/tools/executor.ts)
- [tests/mcp/](./tests/mcp/)
- [docs/mcp-sequence.md](./docs/mcp-sequence.md)
- [docs/adr/0001-mcp-extension-boundary.md](./docs/adr/0001-mcp-extension-boundary.md)

**验收结果**

本地 Node.js MCP 服务的启动、发现、工具注册、调用、取消和退出链路已经落地。`npx`、`uvx`、HTTP 服务和会话内服务管理仍属于 H03～H05 的后续工作。

</details>

<details open>
<summary>H01 · 从终端耦合到独立运行时（已设计，下一步）</summary>

### H01 · 从终端耦合到独立运行时

**目标**

让执行核心可以脱离真实终端和 DeepSeek 密钥运行，使模拟模型、CLI 和未来客户端共享同一套会话与工具执行逻辑。

**目标架构**

```mermaid
flowchart LR
    cliG[CLI 输入输出] --> controllerG[终端控制器]
    controllerG <--> runtimeG[Agent Runtime]
    runtimeG --> modelG[模型接口]
    runtimeG --> approvalG[审批接口]
    runtimeG --> eventG[事件接收方]
    runtimeG --> toolsG[工具目录与执行器]
    toolsG --> workspaceG[工作区]
```

| 维度 | 当前实现 | H01 目标 |
| --- | --- | --- |
| 核心职责 | 会话历史仍由 `src/cli/repl.ts` 持有 | 运行时持有会话和单轮执行状态 |
| 模型依赖 | `src/agent/agent.ts` 直接依赖 DeepSeek | 通过模型接口注入真实模型或模拟模型 |
| 终端依赖 | Agent 直接使用日志和展示模块 | 终端通过输入、输出、审批和事件接口接入 |
| 测试方式 | 主要通过 CLI 和模型模拟测试 | 可以无终端、无密钥复用同一任务 |
| 当前状态 | H01 尚未交付 | 见 [H01 实施计划](./docs/superpowers/plans/2026-12-18-runtime-terminal.md) |

**关键文件**

- [docs/harness-design.md](./docs/harness-design.md)
- [docs/harness-roadmap.md](./docs/harness-roadmap.md)
- [docs/superpowers/plans/2026-12-18-runtime-terminal.md](./docs/superpowers/plans/2026-12-18-runtime-terminal.md)

**验收结果**

当前仍是目标架构。仓库中尚不存在 `src/runtime/`，也没有完成无密钥导入执行核心的验收。

</details>

## 交付判断

每个模块都需要同时说明代码、测试和用户可观察结果。只有设计文档或接口草图不能单独算作交付。

| 交付证据 | 需要回答的问题 |
| --- | --- |
| 代码 | 模块边界和调用链是否已经实现 |
| 测试 | 正常、失败、取消和边界场景是否可复跑 |
| 终端或接口 | 用户能看到什么，审批和状态如何变化 |
| 数据与副作用 | 文件、进程、连接和会话状态是否符合预期 |
| 已知限制 | 哪些能力还没有真实验收，哪些结果仍然未知 |

详细的模块验收格式见[模块设计与验收模板](./docs/module-checklist.md)。完整路线和依赖关系见[Harness 完整路线图](./docs/harness-roadmap.md)。

## 快速开始

> **运行前请注意**
>
> 文件工具限制在当前工作区内。读取的文件内容和检查输出可能随对话发送给 DeepSeek，文件名规则无法识别源码中硬编码的密钥。请只在可信的项目中运行。检查命令仍以当前用户权限运行，文件工具的路径规则无法隔离子进程。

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

例如，`--workspace ./workspaces` 和 `--workspace ./workspaces/520` 会打开两个独立工作区。前者读取 `workspaces/minicode.config.json`，后者只读取 `workspaces/520/minicode.config.json`。在后者中执行 `read_file("index.html")` 时，程序读取 `workspaces/520/index.html`，搜索结果和修改预览也从 `520` 开始计算相对路径。

程序内部可以在同一进程中同时维护多个项目。`loadProject(root)` 在创建项目时读取一次配置，并保存根目录、检查命令和禁用名单。`createToolCatalog(report, project)` 为每个会话创建独立工具目录。文件操作、审批和子进程都使用该目录绑定的项目，宿主进程的当前目录保持不变。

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

查看 [项目架构与执行时序图](./docs/architecture.md)，从启动、模型决策一路跟到工具审批和结果回写。

从 [runCodingAgentLoop()](./src/cli/repl.ts) 开始阅读源码。它负责接收用户输入、维护对话记录，再由 [runAgentTurn()](./src/agent/agent.ts) 处理当前任务中的多次模型调用。

1. 将用户输入追加到 `conversation`。首次对话时，消息列表中已经包含 `SYSTEM_PROMPT` 和 `ERROR_RECOVERY_PROMPT`。
2. `agent.ts` 在每一步调用 `catalog.snapshot()`，把当前可用的内置工具和 MCP 工具描述交给 `executeLlmCall()`，通过 OpenAI SDK 请求 DeepSeek。当前模型是 `deepseek-flash`。
3. 如果模型返回 `tool_calls`，程序先保存这条助手消息，再按顺序从本步快照查找工具。执行前会核对工具是否仍然有效。审批期间被停用的工具不能继续执行，同名新服务也不能接管旧调用。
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

程序只读取当前工作区根目录的 `minicode.config.json`，修改后重启生效。启动提示会显示配置文件的完整路径。仓库自带的[配置示例](./minicode.config.json)仅在工作区为 minicode 仓库本身时生效。`disabledTools` 中的工具会从模型可见列表和本地执行器同时移除。程序内部还可用 `catalog.unregisterTool(name)` 注销当前会话中的内置工具，其他会话不受影响。模型不能自行调用这个管理函数。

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

## MCP 外部工具

下文介绍当前可运行的本地服务。通用 `mcpServers`、`minicode mcp` 子命令与会话内 `/mcp` 菜单见[可插拔 MCP 扩展设计](./docs/superpowers/specs/2026-12-18-mcp-extensions-design.md)，这些功能尚未上线。

查看 [MCP 交互时序图](./docs/mcp-sequence.md)，跟踪工作区启动、工具发现、模型调用、断线和退出。

每个工作区独立选择 MCP 服务。程序不会向上查找配置，也不会从 minicode 安装目录继承服务。切换工作区后需重新启动并审批。没有配置文件时，程序仍可使用内置文件工具，不会自动向项目写入配置或示例代码。

| 在 minicode 根目录启动 | 实际读取的配置 |
| --- | --- |
| `npm start -- --workspace .` | `./minicode.config.json` |
| `npm start` 且 `MINICODE_WORKSPACE=./workspaces` | `./workspaces/minicode.config.json` |
| `npm start -- --workspace ./workspaces/520` | `./workspaces/520/minicode.config.json` |

例如，要让 `520` 独立使用术语表，就在 `workspaces/520/minicode.config.json` 中写入下面的配置。文件已存在时只合并 `mcpServers` 下的条目，保留原来的 `checks`、`disabledTools` 和其他服务。

```json
{
  "mcpServers": {
    "glossary": {
      "enabled": true,
      "preset": "glossary",
      "args": [],
      "allowedTools": ["lookup"],
      "timeoutMs": 15000
    }
  }
}
```

每个启用的服务在 `preset` 和 `script` 中选一项。

省略 `allowedTools` 时，发现到的工具仍需通过名称和参数模式校验。显式空数组无效。Draft-07、2019-09、2020-12 只支持[基础子集](./docs/superpowers/specs/2026-12-15-mcp-compatibility-design.md)。

- `preset` 目前只支持 `glossary`。入口随 minicode 提供，项目无需复制 `examples/mcp` 或安装示例依赖。术语表只查询内存中的词条。
- `script` 指向工作区自己的 JS 或 TS 脚本。例如 `"script": "tools/docs.mjs"` 在上述项目中指向 `workspaces/520/tools/docs.mjs`。绝对路径、越界路径和链接不能作为项目脚本。缺失的脚本不会回退到安装目录。

两种服务都用 Node.js 启动，子进程工作目录固定为审批时显示的当前工作区。项目不能配置命令、环境变量或工作目录。每个工作区最多 4 个服务。模型看到的名字会带上服务前缀，例如 `mcp__glossary__lookup`，真正发给进程的仍是原名 `lookup`。

启动和调用是两次独立确认：

1. 启动前展示工作区、服务名和完整命令。只有选择「允许一次」才会创建进程。确认期间如果脚本被换成另一个文件，即使内容相同也会跳过。
2. 每一次调用再展示服务、原名和完整参数。编辑文件时按过的「本轮允许」不能代替这次确认。

手工检查时，在 minicode 根目录执行 `npm start -- --workspace ./workspaces/520`，核对启动提示中的配置路径，批准术语表后输入以下请求。

```text
请用术语表查 MCP，最多一条，带分类
```

再批准这一次调用。回答里应出现「模型上下文协议」和分类「协议」。拒绝调用会保留连接。请求发出后按 `Ctrl+C` 取消会关闭该服务，重启后可重新连接。其他服务和内置工具仍可使用。退出程序后，示例进程应停止。

离线测试使用模拟模型，不会访问 DeepSeek。上面的手工步骤才需要有效的 `DEEPSEEK_API_KEY`。试完后从配置里删掉 `mcpServers`，或把 `enabled` 改成 `false`，重启即恢复原行为。

| 现象 | 程序怎么处理 |
| --- | --- |
| 配置写错、拒绝启动、脚本在确认时变了 | 跳过该服务，不写进对话 |
| 调用参数不是合法 JSON，或类型不对 | 不询问、不发送，把错误交回模型 |
| 你拒绝这一次调用 | 停止本轮，连接保留 |
| 调用发出后超时或服务断开 | 撤下该服务的工具。结果可能已经在对方执行，详情里会有 `outcome: "unknown"` |
| 外部工具只返回图片等非文本 | 不把字节放进对话，记为无法展示 |

外部工具的说明和返回内容只供当前任务参考。它们不能改变授权，也不能要求程序自动打开其中的链接。批准启动意味着这个本地程序以当前用户权限运行，路径限制管不到它自己再启动的进程。

## 权限与确认

查看 [权限设计图](./docs/architecture.md#5-权限设计)，了解哪些工具可以直接执行、哪些需要逐次确认，以及本轮授权的适用范围。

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

自定义检查和 MCP 服务在审批前后都会核对入口文件的身份、变更时间和 SHA-256 摘要。即使内容相同，替换入口文件也会使本次授权失效。这个检查只覆盖入口文件。检查进程仅继承运行所需的部分环境变量，仍可自行读取磁盘上的文件。运行前请确认脚本和依赖可信。

## 异常恢复与执行边界

`executeToolCall()` 校验工具名、JSON 格式和必填参数。它用 `ToolResult` 返回成功数据或结构化错误。比如 `read_file` 找不到文件时，模型会收到 `FILE_NOT_FOUND`，可以调用 `list_files` 核对路径后重试。具体如何恢复由模型决定。

- `edit_file` 缺少 `old_str` 时返回 `INVALID_ARGUMENTS`。明确传入空字符串仍会新建或覆盖文件。匹配失败时返回 `TEXT_NOT_FOUND`，原文件保持不变。
- `run_check` 收到非零退出码时返回 `CHECK_FAILED` 和检查输出，超时则返回 `TIMEOUT`。
- 每次用户输入最多触发 20 步模型决策（`MAX_STEPS`）。同一步可以执行多个工具。达到上限或模型请求失败时，程序保留对话并等待下一次输入，已写入的文件不会自动回滚。

## 学习路线

01～09.9 记录基础 CLI 的实现过程。查看当前工作和下一步，请回到[当前状态](#当前状态)。

**第一次读 TypeScript？** 跑通 `npm start` 后，可从[零基础代码导览](./READING.md)开始。程序从 [src/main.ts](./src/main.ts) 启动，核心循环在 [src/agent/agent.ts](./src/agent/agent.ts)。

重构前的[单文件版本](./examples/single-file/coding_agent_from_scratch.ts)和[配套日志模块](./examples/single-file/logger.ts)保存在 `examples/single-file/`，方便对照学习。配置好密钥后，可在项目根目录运行 `npx tsx examples/single-file/coding_agent_from_scratch.ts` 启动旧版。`npm start` 仍然启动模块化版本。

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
| 09 | [MCP 工具扩展](./docs/superpowers/plans/2026-12-15-mcp-tools.md) | 连接本地服务、发现与注册工具、调用与取消 | ✅ 基础完成 |
| 09.9 | [MCP 脚本兼容](./docs/superpowers/plans/2026-12-15-mcp-compatibility.md) | Draft-07 基础模式、可选工具名单、工作区入口 | 基础测试已通过 |
