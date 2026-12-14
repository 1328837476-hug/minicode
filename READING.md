# 零基础读懂 minicode

先带着一个问题看代码。**我只问了一句话，程序为什么要找模型两次？**

## 第一步，跑一次离线演示

在 VS Code 打开项目文件夹，选择「终端 → 新建终端」。如果刚下载项目，先运行一次 `npm ci` 安装依赖。接着运行下面的命令。

```sh
npm run demo
```

演示固定问「npm start 会运行什么命令？」。模型的两次回复由本地代码模拟，读取文件、检查权限和处理对话都使用正式程序的代码。它只读取 `package.json`，不调用外部模型，也不修改文件。

先看输出的最后一行。

```text
user → assistant → tool → assistant
```

| 顺序 | 谁在说话 | 这次说了什么 |
| --- | --- | --- |
| 1 | `user` 用户 | npm start 会运行什么命令？ |
| 2 | `assistant` 助手 | 请帮我读取 `package.json`。 |
| 3 | `tool` 工具 | 我读到了文件，这是内容。 |
| 4 | `assistant` 助手 | npm start 会运行 `tsx src/main.ts`。 |

第一次模型只提出读取请求。程序把读取结果补进对话，第二次模型才看到了文件内容。普通问答可以直接回答，一次就够。复杂任务也可以重复多次。

## 第二步，先读三个文件

在 VS Code 按 `Ctrl+P`，输入文件名打开它。按 `Ctrl+F` 搜索表格中的关键词。第一遍可以跳过看不懂的符号。

| 打开文件 | 搜索 | 只看一个问题 |
| --- | --- | --- |
| [src/demo.ts](./src/demo.ts) | `const question` | 从文件底部开始看，问题如何放进 `conversation`？ |
| [src/agent/agent.ts](./src/agent/agent.ts) | `await executeLlmCall` | 拿到模型回复后，程序怎么判断要不要调工具？ |
| [src/tools/builtin/read-file.ts](./src/tools/builtin/read-file.ts) | `fs.readFileSync` | 哪一行真正从电脑里读取文件？ |

读完第三个文件，再回到 `agent.ts` 搜索 `role: "tool"`。找到这里，就能看见读取到的结果如何回到对话里。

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

**动手观察**。在 VS Code 终端下拉菜单里新建「JavaScript 调试终端」。打开 `agent.ts`，点 `const calls = ...` 左侧的行号边栏，出现红点后运行 `npm run demo`。程序第一次暂停时，把鼠标悬停在 `message` 和 `conversation` 上。按 `F5` 继续，再看一次。第一次对话里有 1 条消息，第二次有 3 条。再按 `F5` 就可以看见最后的 4 条消息。点击红点可取消断点。

## 第三步，换成真实对话

按 [README 的快速开始](./README.md#快速开始) 配置密钥后，运行 `npm start`。真实对话会发送请求，可能产生费用。可以输入「请只读取 package.json，告诉我 npm start 会运行什么命令」。

| 你想知道什么 | 去哪里看 |
| --- | --- |
| 哪个文件负责启动程序？ | [main.ts](./src/main.ts) 把模型调用和工具执行这两个函数交给 Agent。演示里同一个位置用的是 `simulateModel`。 |
| `You:` 在哪里等我输入？ | [cli/repl.ts](./src/cli/repl.ts) 的 `rl.question`。外层 `while` 每次等一句新输入，`runTurn` 处理这句话。 |
| 发给模型的初始指令是什么？ | [agent/prompts.ts](./src/agent/prompts.ts) 保存系统指令和出错时的处理建议。 |
| 真的请求模型是哪一行？ | [llm/deepseek.ts](./src/llm/deepseek.ts) 的 `deepseekClient.chat.completions.create(request)`。 |
| 工具名如何找到对应代码？ | [tools/registry.ts](./src/tools/registry.ts) 把 `read_file` 等名字和具体工具对应起来。 |
| 谁判断能不能读写？ | [tools/executor.ts](./src/tools/executor.ts) 校验参数，再调用 [security/permission.ts](./src/security/permission.ts) 和 [security/workspace.ts](./src/security/workspace.ts) 中的规则。 |
| 修改文件为什么要确认？ | [edit-file.ts](./src/tools/builtin/edit-file.ts) 先算出改动，[diff.ts](./src/cli/diff.ts) 显示预览，[confirm.ts](./src/cli/confirm.ts) 等待授权。授权后 `applyEdit` 复查文件再写入。 |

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
