# 零基础读懂 minicode

先带着一个问题看代码。**我只问了一句话，程序为什么要找模型两次？**

## 第一步，跑一次真实对话

在 VS Code 打开项目文件夹，选择「终端 → 新建终端」。如果刚下载项目，先运行一次 `npm ci` 安装依赖，再按 [README 的快速开始](./README.md#快速开始) 配置密钥。接着运行：

```sh
npm start
```

看到 `You:` 后输入：

```text
请只读取 package.json，告诉我 npm start 会运行什么命令。不要修改文件。
```

模型往往会先请求读取文件，程序把工具结果写回对话，再问一次模型才得到最终回答。普通问答可以直接回答，一次就够；复杂任务可以重复多次。

对话里常见的角色顺序是：

```text
user → assistant → tool → assistant
```

| 顺序 | 谁在说话 | 这次说了什么 |
| --- | --- | --- |
| 1 | `user` 用户 | npm start 会运行什么命令？ |
| 2 | `assistant` 助手 | 请帮我读取 `package.json`。 |
| 3 | `tool` 工具 | 我读到了文件，这是内容。 |
| 4 | `assistant` 助手 | npm start 会运行 `tsx src/main.ts`。 |

## 第二步，先读三个文件

在 VS Code 按 `Ctrl+P`，输入文件名打开它。按 `Ctrl+F` 搜索表格中的关键词。第一遍可以跳过看不懂的符号。

| 打开文件 | 搜索 | 只看一个问题 |
| --- | --- | --- |
| [src/main.ts](./src/main.ts) | `runCodingAgentLoop` | 启动后谁把对话交给 Agent？ |
| [src/agent/agent.ts](./src/agent/agent.ts) | `await executeLlmCall` | 拿到模型回复后，程序怎么判断要不要调工具？ |
| [src/tools/builtin/read-file.ts](./src/tools/builtin/read-file.ts) | `fs.readFileSync` | 哪一行真正从电脑里读取文件？ |

读完第三个文件，再回到 `agent.ts` 搜索 `role: "tool"`。找到这里，就能看见读取到的结果如何回到对话里。在 `executeLlmCall` 上按 `Ctrl+点击`，可以跳到 [llm/deepseek.ts](./src/llm/deepseek.ts) 的真实实现。

### 把关键代码翻译成白话

`conversation` 是一份按顺序排列的消息列表。每条消息都有 `role`，表示谁发的。`content` 通常存放文字。`conversation.push(...)` 就是往列表末尾追加一条消息。

```ts
const message = await executeLlmCall(conversation);
const calls = message.tool_calls ?? [];
```

第一行把对话交给模型，等回复到达后，把回复取名为 `message`。第二行取出模型提出的工具请求。如果没提供这项内容，`?? []` 就给一个空列表。

接下来只跟踪两个分支。

- `if (!calls.length)` 表示工具请求数量为零。程序保存回答，执行 `return` 结束这一轮。
- `for (const call of calls)` 表示依次处理每个工具请求。每得到一个结果，就把它加到对话里。外层 `for` 再次询问模型。

**动手观察**。在 VS Code 终端下拉菜单里新建「JavaScript 调试终端」。打开 `agent.ts`，点 `const calls = ...` 左侧的行号边栏，出现红点后运行 `npm start`，输入上面的只读问题。程序第一次暂停时，把鼠标悬停在 `message` 和 `conversation` 上。按 `F5` 继续，再看一次。点击红点可取消断点。

## 第三步，顺着入口往下读

| 你想知道什么 | 去哪里看 |
| --- | --- |
| 哪个文件负责启动程序？ | [main.ts](./src/main.ts) 把 `runAgentTurn` 交给 REPL 循环。 |
| `You:` 在哪里等我输入？ | [cli/repl.ts](./src/cli/repl.ts) 的 `rl.question`。外层 `while` 每次等一句新输入，`runTurn` 处理这句话。 |
| 发给模型的初始指令是什么？ | [agent/prompts.ts](./src/agent/prompts.ts) 保存系统指令和出错时的处理建议。 |
| 真的请求模型是哪一行？ | [llm/deepseek.ts](./src/llm/deepseek.ts) 的 `deepseekClient.chat.completions.create(request)`。 |
| 工具名如何找到对应代码？ | [tools/registry.ts](./src/tools/registry.ts) 把 `read_file` 等名字和具体工具对应起来。 |
| 工作区如何确定？ | [main.ts](./src/main.ts) 先加载 `.env`，再调用 [openWorkspace](./src/cli/workspace.ts) 选择并进入项目目录，最后加载 Agent。此时 [workspace.ts](./src/security/workspace.ts) 才会记录工作区根目录。 |
| 如何创建文件夹？ | [create-directory.ts](./src/tools/builtin/create-directory.ts) 可以单独建空目录。[edit-file.ts](./src/tools/builtin/edit-file.ts) 也会在新文件获得授权后调用同一段代码来补建父目录。 |
| 谁判断能不能读写？ | [tools/executor.ts](./src/tools/executor.ts) 校验参数，再调用 [security/permission.ts](./src/security/permission.ts) 和 [security/workspace.ts](./src/security/workspace.ts) 中的规则。 |
| 等待动画会改变模型回复吗？ | [spinner.ts](./src/cli/spinner.ts) 只在等待期间更新终端。[deepseek.ts](./src/llm/deepseek.ts) 收到完整响应后再交给 [logger.ts](./src/cli/logger.ts) 显示摘要。 |
| 修改文件为什么要确认？ | [edit-file.ts](./src/tools/builtin/edit-file.ts) 先算出改动，[diff.ts](./src/cli/diff.ts) 显示预览。按 `D` 可展开被折叠的改动，按 `Y` 仅允许当前操作。[approval.ts](./src/tools/approval.ts) 在本轮记住 `A` 授予的编辑权限。每次写入前 `applyEdit` 都会复查文件。 |

注意区分两个循环。`repl.ts` 的 `while` 等你说下一句话。`agent.ts` 的 `for` 负责处理你刚说的这句话，最多询问模型 20 次，上限见 [config.ts](./src/config.ts)。

## 卡在 TypeScript 语法时再查

| 写法 | 读法 |
| --- | --- |
| `import { runAgentTurn } from "./agent/agent.js"` | 从另一个文件引入函数。本项目的导入路径写 `.js`，对应源码是 `.ts`，可以按 `F12` 跳转到定义。 |
| `export` | 让其他文件可以引入这个名字。 |
| `const`、`let` | 给值取名字。`const` 不能重新赋值，`let` 可以。用 `const` 保存的列表仍能追加消息。 |
| `conversation: ChatMessage[]` | 冒号后面说明类型。这里要求 `conversation` 是一组聊天消息。 |
| `type`、`interface`、`import type` | 描述或引入数据格式。第一次追踪运行流程时可以略过。 |
| `async`、`await` | 函数里有需要等待的操作。`await` 等结果回来，再执行后面的代码。 |
| `Promise<void>` | 调用者可以等待这个函数完成，完成后没有额外的返回值。 |
| `=>` | 定义一个函数，如 `conversation => runAgentTurn(...)` 表示收到对话后执行一轮任务。 |

读完可以合上代码试着回答三个问题。谁负责等你输入？谁真正读取文件？谁把读取结果交给下一次模型调用？答案分别在 `repl.ts`、`read-file.ts`、`agent.ts`。
