# Coding Agent 本地会话捕获调研

本文面向个人可观测性（observability）产品：梳理主流 coding agent 在本机如何落盘 session / transcript，以及「对话 / 工具 / 用量 / 成败」各自是否容易抽取。**只收录可核验的一手材料**（官方文档、厂商论坛员工回复、公开仓库源码、以及本机实测路径）；未核验的路径一律标为 unknown，禁止猜测补全。

产品范围与 v1 边界见 [`foundational-research.md`](./foundational-research.md)。本文是采集面的深潜；实现时以本文路径与事件表为准，以基础研究的产品决定为准。

调研日期：2026-11-18。本机观测环境：macOS（`darwin`），用户 home 下已安装 WorkBuddy、Cursor、Claude Code、Codex CLI。

---

## 1. WorkBuddy（腾讯 CodeBuddy / WorkBuddy Desktop）

### 1.1 磁盘路径（已核验）

| 模式 | 路径 |
| --- | --- |
| 会话 transcript（主源） | `~/.workbuddy/projects/<project-slug>/<session-uuid>.jsonl` |
| 会话旁路元数据（部分会话） | `~/.workbuddy/projects/<project-slug>/<session-uuid>.meta.json` |
| 大工具输出溢出 | `~/.workbuddy/projects/<project-slug>/<session-uuid>/tool-results/`（如 `call_…-render.txt`） |
| 子代理 | `~/.workbuddy/projects/<project-slug>/<session-uuid>/subagents/agent-<id>.jsonl`（同目录可有无后缀子目录） |
| 应用级 SQLite 索引/用量 | `~/.workbuddy/workbuddy.db`（表含 `sessions`、`session_usage` 等） |
| 同族 CLI 配置根（官方文档） | `~/.codebuddy/projects/` 等（见下「官方同源说明」） |

**`<project-slug>` 观测规则（本机）：** 工作区绝对路径去掉前导 `/`，并将 `/` 换成 `-`，大小写与空格保留。例：`/Users/azo/Work-EMPOWER/kjbpmvue` → `Users-azo-Work-EMPOWER-kjbpmvue`。

**本机实测样例：**

- `/Users/azo/.workbuddy/projects/Users-azo-Work-EMPOWER-kjbpmvue/ff0b8a78-4bc2-4146-9cdc-422e828f01ed.jsonl`
- 旁路：`…/ff0b8a78-…/tool-results/`、`…/subagents/`
- `~/.workbuddy/workbuddy.db`：`sessions` ≈ 652 行，`session_usage` ≈ 509 行（观测当日）

### 1.2 文件格式

- **主格式：JSONL**，一行一个事件对象。
- 常见顶层字段：`type`、`id`、`parentId`、`timestamp`（epoch ms）、`sessionId`、`cwd`、`providerData`、`_meta`。
- **消息内容**偏 OpenAI Responses 风格：`content: [{ type: "input_text"|"output_text", text }]`。
- **工具调用独立成行**（不嵌在 `message` 内）：`function_call` / `function_call_result`。
- 可选 `.meta.json`：本机见过的键仅 `codebuddy.ai/hostKind`、`acpConnectionId`（并非每会话都有）。
- **辅助 SQLite**：`session_usage(session_id, used, size, updated_at, credit_json)`；`sessions` 含 `cwd`、`title`、`custom_title`、`status`、`model`、`created_at` 等——适合做会话目录，不宜当作完整 transcript。

### 1.3 已知记录 / 事件类型（本机 JSONL 统计）

对上述样例（1187 行）观察到的 `type` 分布：

| type | 含义（据字段语义） | 样例计数 |
| --- | --- | --- |
| `session-meta` | 宿主/会话元数据 | 17 |
| `message` | 用户/助手消息（顶层 `role`） | 15 |
| `reasoning` | 思考过程 | 206 |
| `function_call` | 工具调用（`name`、`callId`、JSON 字符串 `arguments`） | 365 |
| `function_call_result` | 工具结果（`status`、`output`） | 365 |
| `file-history-snapshot` | 文件历史快照元数据 | 138 |
| `ai-title` | AI 生成标题 | 1 |
| `credit-usage` | 积分/计费事件（`providerData.credit`） | 80 |

`function_call.message.usage` / `providerData.usage` 可见 token 字段（本机样例为 camelCase：`inputTokens` / `outputTokens` / `totalTokens`，含 cache / reasoning 明细）。公开适配器说明中亦提到 snake_case 变体——**字段命名存在版本差异**。

### 1.4 易抽取 vs 难抽取

| 信号 | 难度 | 说明 |
| --- | --- | --- |
| 对话文本 | 易 | `type=message` + `input_text`/`output_text` |
| 工具调用与结果 | 易 | 成对 JSONL 行；大输出可能在 `tool-results/` 外置文件 |
| Shell / 命令 | 中 | 需按工具名（如 Bash）解析 `arguments` / `output` |
| 文件编辑 | 中–难 | `file-history-snapshot` + `~/.workbuddy/file-history/` 存在，但完整 diff 语义需另适配；JSONL 本身多为快照元数据 |
| Tokens | 易（有条件） | 挂在 `function_call` 等记录的 `usage` / `providerData.usage`；命名可能 camel/snake |
| 成本 / credit | 易 | `credit-usage.providerData.credit`；`session_usage.credit_json` 可作汇总 |
| 成功 / 失败 | 中 | `function_call_result.status`（如 `completed`）；会话级成败需结合 `sessions.status` 与业务规则 |

### 1.5 来源

1. **本机文件系统观测**（2026-11-18）：`~/.workbuddy/projects/**/*.jsonl`、`workbuddy.db`。
2. **腾讯云官方文档（CodeBuddy 同源布局）**：[WorkBuddy Enterprise · `.codebuddy` 目录结构说明](https://cloud.tencent.com/document/product/1831/137016) — 明确 `~/.codebuddy/projects/` 存会话 `.jsonl` 与 `tool-results/`，以及 `history.jsonl`、`file-history/`、`usage-data/` 等。WorkBuddy Desktop 使用独立 home `~/.workbuddy`，布局与文档中的 `projects/` 运行时模型一致（本机已对照）。
3. **公开 issue 中引用的真实路径（非官方，但路径与本机一致）**：[PI-Desktop#132 WorkBuddy session import](https://github.com/vastsa/PI-Desktop/issues/132) — 写出 `~/.workbuddy/projects/<project-slug>/<session-uuid>.jsonl` 与 record types。
4. **公开适配器规格（第三方，路径与 record types 与本机一致）**：[`@qoder-ai/better-harness` WorkBuddy Host Adapter](https://cdn.jsdelivr.net/npm/@qoder-ai/better-harness@0.6.4/docs/specs/2026-07-30-workbuddy-host-adapter.md)。

> 缺口：未找到单独标题为「WorkBuddy Desktop 将会话写在 `~/.workbuddy`」的腾讯官方专页；官方页写的是 `~/.codebuddy`。二者关系以本机布局 + 公开说明「Desktop 将 `CODEBUDDY_CONFIG_DIR` 指到 WorkBuddy home」为证据链，导入器应同时支持 `WORKBUDDY_CONFIG_DIR` / `~/.workbuddy` / `~/.workbuddy-ai`（后者本机未验证是否存在）。

---

## 2. Cursor（Agent transcripts / Composer / Chat）

Cursor 至少有两套「会话真相源」，**不能用单一路径覆盖**：

1. **Agents Window / Agent CLI 可读 JSONL transcripts**（明文、按工作区分目录）
2. **IDE Composer / 侧边栏聊天**（主要在 VS Code 风格的 `state.vscdb` SQLite；另有搜索索引 DB）

### 2.1 磁盘路径（已核验）

#### A. Agent transcripts（JSONL，推荐作为 agent 轨迹主源）

```text
~/.cursor/projects/<workspace-slug>/agent-transcripts/<session-uuid>/<session-uuid>.jsonl
~/.cursor/projects/<workspace-slug>/agent-transcripts/<session-uuid>/subagents/<subagent-uuid>.jsonl
```

**`<workspace-slug>` 观测规则：** 与 WorkBuddy 类似，绝对路径 `/` → `-`。例：`/Users/azo/Workspace/ts-ai-agent-project` → `Users-azo-Workspace-ts-ai-agent-project`。

同项目目录下本机还见过：`terminals/`、`mcps/`、`canvases/`、`agent-tools/`（运行时附属，不是完整对话存储）。

**Cursor 员工确认（一手）：** 论坛回复明确写出  
`~/.cursor/projects/{workspace-slug}/agent-transcripts/` 与 `.jsonl` 文件。  
来源：[Cant access chat history since latest update](https://forum.cursor.com/t/cant-access-chat-history-since-latest-update/158688)（@mohitjain）。

#### B. Composer / 侧边栏聊天（SQLite）

| 路径（macOS） | 角色 |
| --- | --- |
| `~/Library/Application Support/Cursor/User/globalStorage/state.vscdb` | 全局 KV：对话正文与元数据（本机存在；约 GB 级） |
| 同目录 `state.vscdb-wal` / `state.vscdb-shm` | SQLite WAL |
| `~/Library/Application Support/Cursor/User/globalStorage/conversation-search.db` | 对话搜索索引（本机存在） |
| `~/Library/Application Support/Cursor/User/workspaceStorage/<hash>/state.vscdb` | 工作区级 UI 索引（侧边栏列表常依赖此） |

本机对 `globalStorage/state.vscdb` 只读统计（**不导出内容**）：

- 表：`ItemTable`、`cursorDiskKV`、`composerHeaders`、`remoteAgentHeaders`
- `cursorDiskKV` 键前缀计数（观测当日）：`agentKv` ~108k、`bubbleId` ~55k、`checkpointId` ~1.5k、`composerData` ~416

社区与论坛用户报告的键约定（**非官方 schema 文档**，但与本机键前缀吻合）：

- `composerData:<composerId>` — 会话元数据 / bubble 头列表
- `bubbleId:<composerId>:<bubbleId>` — 单条消息
- `checkpointId:…` / `agentKv:…` — checkpoint 与 blob

相关讨论（用户逆向 + 员工提示勿手改 DB）：  
[Unable to restore conversations from … state.vscdb](https://forum.cursor.com/t/unable-to-restore-conversations-from-original-37-gb-state-vscdb-database-request-for-assistance/165794)、  
[Chat history lost … composerHeaders](https://forum.cursor.com/t/chat-history-lost-from-sidebar-after-manually-applying-update-to-3-23-5-pinned-chats-survive/173407)。

#### C. 其他本机相关存储（次要）

| 路径 | 说明 |
| --- | --- |
| `~/.cursor/ai-tracking/ai-code-tracking.db` | 表含 `ai_code_hashes`、`tracked_file_content`、`conversation_summaries` 等；偏代码追踪，非完整 chat |
| `~/Library/Application Support/Cursor/AgentStores/cursor_agent_stores/<id>/` | Agent 文件型 store（含 `files/`、`.sync/index.sqlite`）；**不是** transcript JSONL |
| `~/.cursor/chats/…/store.db` | 第三方指南常提；**本机未找到** → 标为 **unknown / 可能已废弃或未启用** |

Windows 等价根目录（论坛/文档常用表述，本机未测）：`%USERPROFILE%\.cursor\projects\`；AppData：`%APPDATA%\Cursor\User\`。

### 2.2 文件格式

**JSONL transcripts（观测）：**

- 多数行为：`{ "role": "user"|"assistant", "message": { "content": [ … ] } }`
- `content` block：`{ "type": "text", "text": "…" }`、`{ "type": "tool_use", "name": "…", "input": {…} }`
- 另有生命周期行：`{ "type": "turn_ended", "status": "success"|"error", "error"?: "…" }`
- 用户文本常包在 `<user_query>…</user_query>`（harness 注入上下文与真正用户句混排）

**本机富会话样例**（258 行）：`user` 14、`assistant` 243、`turn_ended` 1；`tool_use` block 367；**`tool_result` = 0；usage/token 字段 = 0**。

**SQLite：** opaque JSON blobs in KV；无公开稳定 schema。体积可极大；打开时需处理 WAL。

### 2.3 易抽取 vs 难抽取

| 信号 | 难度 | 说明 |
| --- | --- | --- |
| 对话文本（Agent JSONL） | 易 | `role` + `text` blocks；需剥离 harness 包装标签 |
| 工具调用（名称/参数） | 易 | `tool_use` 内嵌于 assistant `message` |
| 工具结果 | 难（JSONL） | 本机主 transcript **不含** tool results；结果可能只在 UI DB、子代理 transcript、或根本不落盘明文 |
| Shell / 命令 | 中 | 从 `Shell`/`Bash` 类 `tool_use.input` 解析；缺结果则无 exit code |
| 文件编辑 | 难 | JSONL 不保证含 diff；可能在 `bubbleId` / checkpoint / `ai-tracking` — 格式未官方文档化 |
| Tokens / 成本 | 难（JSONL） | 本机 agent transcript **无** usage；是否在 `state.vscdb` 内 **unknown** |
| 成功 / 失败 | 中 | `turn_ended.status`；单工具成败在 JSONL 中常缺失 |

### 2.4 来源

1. **Cursor 论坛员工回复（一手路径）**：[forum.cursor.com #158688](https://forum.cursor.com/t/cant-access-chat-history-since-latest-update/158688)。
2. **本机文件系统 + sqlite3 只读统计**（2026-11-18）。
3. **论坛用户逆向（二级，路径已在本机复核）**：`state.vscdb` / `composerData` / `bubbleId` 讨论帖（见上）。

> 缺口：Cursor 官方 docs 未找到「transcript schema」专页；`store.db` 路径本机不存在；JSONL 与 Composer DB 的会话 ID 对应关系 **unknown**。

---

## 3. 对比：Claude Code / Codex（异质性样本）

仅在有一手或接近一手证据时简述，用于说明「不能一套 importer 打天下」。

### 3.1 Claude Code

| 项 | 内容 |
| --- | --- |
| 路径 | `~/.claude/projects/<encoded-cwd>/<session-id>.jsonl`；编码规则：非字母数字 → `-`；超长路径截断+hash（官方说明） |
| 格式 | JSONL；官方称 entry format **内部且会随版本变**，不建议脚本强依赖 schema |
| 附属 | `…/<session>/subagents/`、`tool-results/`、`file-history/` 等（官方 directory 文档） |
| 本机 | 存在，例如 `~/.claude/projects/-Users-azo-Work-EMPOWER-video-project-videoservice/<uuid>.jsonl`；前几行可见 `user` / `assistant` / `attachment` / `file-history-snapshot` / `ai-title` 等（与 WorkBuddy/Cursor 字段名均不同） |

**一手来源：**

- [Manage sessions](https://code.claude.com/docs/en/sessions) — 明确 JSONL 路径与「内部格式会变」。
- [Explore the .claude directory](https://code.claude.com/docs/en/claude-directory) — `projects/`、`tool-results/`、`subagents/` 等。

### 3.2 OpenAI Codex CLI

| 项 | 内容 |
| --- | --- |
| 路径 | `$CODEX_HOME/sessions/YYYY/MM/DD/rollout-<timestamp>-<thread-id>.jsonl`（默认 `CODEX_HOME=~/.codex`） |
| 组织方式 | **按日期**，不是按 project slug — 与 Claude/WorkBuddy/Cursor 都不同 |
| 格式 | JSONL envelope：`{ timestamp, type, payload }`；本机见 `session_meta` / `event_msg` / `response_item` / `turn_context`；payload 含 `user_message`、`function_call`、`function_call_output`、`token_count` 等 |
| 本机样例 | `~/.codex/sessions/2026/04/18/rollout-2026-04-18T21-33-50-019da0cc-….jsonl`；另有 `~/.codex/session_index.jsonl` |

**一手来源：**

- [openai/codex `codex-rs/rollout/src/recorder.rs`](https://github.com/openai/codex/blob/main/codex-rs/rollout/src/recorder.rs) — 注释与实现写明 `~/.codex/sessions/YYYY/MM/DD` 与 `rollout-…jsonl`。

---

## 4. 对比表

| Agent | Path | Format | Tool calls | Usage/tokens | Import strategy |
| --- | --- | --- | --- | --- | --- |
| **WorkBuddy** | `~/.workbuddy/projects/<slug>/<session>.jsonl`（+ `tool-results/`、`subagents/`；索引 `workbuddy.db`） | JSONL 事件流 + 可选 SQLite | 独立行 `function_call` / `function_call_result`（结果齐全） | JSONL 内 `usage` + `credit-usage`；DB `session_usage` | 按 slug 扫目录；解析 typed events；外置 tool-results 二次关联；usage 字段做 camel/snake 归一 |
| **Cursor Agent JSONL** | `~/.cursor/projects/<slug>/agent-transcripts/<id>/<id>.jsonl`（+ `subagents/`） | JSONL：`role` + `message.content` blocks + `turn_ended` | `tool_use` 内嵌；**结果常缺失** | JSONL 中 **未见** | 扫 projects；按 role/blocks 抽对话与调用；成败看 `turn_ended`；不要期望 tokens |
| **Cursor Composer/IDE** | macOS `~/Library/Application Support/Cursor/User/globalStorage/state.vscdb`（+ workspaceStorage） | SQLite KV（`composerData` / `bubbleId` / …） | 可能在 bubble JSON 内（社区报告）；**无公开 schema** | **unknown** | 单独 adapter：只读打开 DB+WAL；按键前缀导出；与 JSONL **不保证** ID 对齐；体积与锁是一等公民问题 |
| **Claude Code**（对照） | `~/.claude/projects/<encoded>/<session>.jsonl` | JSONL（官方：内部、易变） | 有 tool use/result（文档）；另有 `tool-results/` | 文档提到 run 级 usage 更宜走 CLI `--output-format json` 等 | 官方建议优先 `/export` 或稳定 API，而非死磕 schema |
| **Codex CLI**（对照） | `~/.codex/sessions/YYYY/MM/DD/rollout-*.jsonl` | JSONL envelope `type`+`payload` | `function_call` / `function_call_output` 等在 payload | `token_count` 等 payload（本机可见） | **按日期树扫描**或读 `session_index.jsonl`；cwd 在文件内而非路径上 |

---

## 5. 为何「单一通用 importer」会失败

1. **目录键不同：** project-slug（WorkBuddy/Cursor/Claude）vs 日期树（Codex）vs Electron `globalStorage` hash（Cursor IDE）。
2. **事件模型不同：** 顶层 `type` 枚举（WorkBuddy）vs `role`+blocks（Cursor JSONL）vs `type`+`payload`（Codex）vs 易变内部类型（Claude）。
3. **工具结果放置不同：** WorkBuddy/Codex 多在 transcript；Cursor Agent JSONL 本机观测常只有 calls。
4. **用量位置不同：** WorkBuddy/Codex 在 JSONL；Cursor Agent JSONL 本机无；Claude 官方劝你走别的接口。
5. **双源并存（Cursor）：** 可读 JSONL ≠ 侧边栏 DB；只扫一种会漏会话或漏字段。
6. **版本漂移：** WorkBuddy usage 字段命名、Claude 内部 format、Cursor DB 键都会变；硬编码单一 schema 脆弱。

---

## 6. Capture adapters（建议）

推荐：**一个稳定的内部 Session 模型 + 每 agent 一个只读 Adapter**，禁止「万能 JSONL 解析器」。

### 6.1 Adapter 接口（自然语言）

**输入（Input）**

- `home` / 显式 root 覆盖（如 `WORKBUDDY_CONFIG_DIR`、`CODEX_HOME`、`CLAUDE_CONFIG_DIR`）
- 可选过滤：工作区绝对路径、时间窗、session id 列表
- 能力开关：是否跟随 subagents、是否读取外置 `tool-results`、是否打开 SQLite（Cursor/WorkBuddy）

**输出（Output）— 归一化 Session 草稿**

- `agent`：`workbuddy` | `cursor-agent-jsonl` | `cursor-composer-db` | `claude-code` | `codex` | …
- `sessionId`、`workspacePath?`、`startedAt`/`endedAt?`、`title?`
- `turns[]`：`role`、纯文本、原始引用（文件路径+行号或 DB key）
- `toolCalls[]`：`name`、`args`、`result?`、`status?`、`startedAt?`
- `usage[]`：可选；`inputTokens?`、`outputTokens?`、`credit?`、`raw`（保留原文）
- `outcome`：`success` | `error` | `unknown` + 证据指针
- `provenance`：适配器名、格式版本猜测、完整度标记（如 `toolResults: missing`）

**非目标**

- 不写回各产品目录；不解析未文档化的 protobuf/加密 blob（除非后续单独立项）
- 不在通用层做「猜字段 fallback」；归一化规则写在各 adapter 内并版本化

### 6.2 落地顺序建议

1. **WorkBuddy JSONL adapter** — 信号最全，适合做观测产品 MVP。  
2. **Cursor agent-transcripts adapter** — 易得对话与 tool calls；明确标注缺 results/tokens。  
3. **Cursor `state.vscdb` adapter（只读、可选）** — 补 IDE 侧历史；单独处理锁与体积。  
4. 需要对照时再加 **Claude / Codex** adapters，验证「日期树 / 易变 schema」分支。

---

## 7. 缺口与未核验项

- WorkBuddy Desktop ↔ `~/.workbuddy` 的**官方专页**仍缺；目前靠 CodeBuddy 官方布局 + 本机对照。
- Cursor **官方** transcript / Composer schema 文档未找到。
- `~/.cursor/chats/**/store.db`：第三方常写，**本机不存在**。
- Cursor JSONL 与 `composerData` / `bubbleId` 的 ID 映射：**unknown**。
- Cursor tokens/cost 落盘位置：**unknown**（至少不在本机 Agent JSONL）。
- WorkBuddy `~/.workbuddy-ai`、Windows 路径：本调研未实测。
- Codex `.jsonl.zst` 压缩归档：源码提到 archived/layout 变体，本机样例均为明文 `.jsonl`。

---

## 附录：本机观测命令备忘（只读）

```bash
# WorkBuddy
ls ~/.workbuddy/projects
find ~/.workbuddy/projects -name '*.jsonl' | head

# Cursor agent transcripts
ls ~/.cursor/projects
find ~/.cursor/projects -path '*/agent-transcripts/*.jsonl' | head

# Cursor IDE DB（勿在 Cursor 运行时写入）
ls ~/Library/Application\ Support/Cursor/User/globalStorage/state.vscdb*

# Claude / Codex
ls ~/.claude/projects
ls ~/.codex/sessions
```
