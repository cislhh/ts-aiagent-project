# 个人编码代理可观测性：基础研究

> 来源：本仓库立项前的产品拷问（grill）共识 + 对本机 Cursor / WorkBuddy 会话落盘的一手核对。  
> 日期：2026-11-18  
> 状态：v1 范围已锁；实现未开始。  
> 采集细节深潜（路径 / 事件类型 / 对照 Claude Code·Codex）：[`coding-agent-session-capture.md`](./coding-agent-session-capture.md)

---

## 1. 一句话

做一个**本机个人用**的「AI 干活黑匣子」：从 Cursor / WorkBuddy 把一次 agent 会话捞出来 → 存进本机库 → 拆开时间线回看 → **DeepSeek 自动打分** → 跟自己的历史对比。

不是公司监控大盘，也不是「记录一切编码活动」。

---

## 2. 为什么值得做（问题）

Coding agent 已经能读文件、改代码、跑命令，但一次会话结束后往往只剩聊天窗口。缺少：

- **可回放**：按时间看清它说了什么、动了哪些文件、跑了什么、花了多少
- **可评判**：这次算成功还是翻车、贵不贵、有没有跑偏（默认由 AI 打，人可改）
- **可对比**：自己过去一周/一个月的分数、花费、成败比例

「上传到某个共享的地方」在远期可以是团队仓库；**v1 的共享落点就是本机 SQLite**——先有统一会话模型，以后再迁远程。

---

## 3. 已锁定的产品决定

| 主题 | 决定 |
| --- | --- |
| 用户 | 个人；不要登录 |
| 分析对象 | 只记 **AI agent 会话**，不记手写代码 / 普通 git 轨迹 |
| 核心工作 | 导入 → 解构时间线 → AI 打分 → 个人对比 |
| 明确延后 | 组织大盘、版本管理态势、桌面壳、全自动后台同步 |
| 来源 | WorkBuddy + Cursor；实现顺序 **先 WorkBuddy，再 Cursor** |
| 导入 UX | 扫本机固定目录 → 用户勾选导入（非拖文件、非默默全量同步） |
| 存储 | 本机 SQLite；默认永久保留；可手动删单次 |
| 外形 | 本机小网站（终端启动 → 浏览器打开） |
| 技术 | TypeScript；打分用用户提供的 DeepSeek API Key |
| 打分 | 导入后自动；1–5 分 + 固定标签 + 一句话理由；人可改，改过的算最终分 |
| 打分尺子 | 做完事 > 没搞砸 > 少走弯路 > 花费 |
| 标签（可多选） | 成功 / 翻车 / 太贵 / 跑偏 / 中途重来 / 可用但需手改 |
| 隐私 | 外发打分前做基础打码；内容会出本机（云端模型） |
| 对比页 | 列表 + 分数走势 + 花费 + 成功/翻车比例 |

### v1 完工线

1. 能扫并导入 WorkBuddy  
2. 时间线能看：对话 / 文件 / 命令 / 花费 / 结果  
3. 导入后自动 AI 打分  
4. 能改分与标签  
5. 个人对比（分 / 花费 / 成败）  
6. 外发前打码  
7. Cursor 导入可作为紧接着的工作，不挡宣布 v1 可用  

---

## 4. 最有价值的发现：代理之间并不「同构」

立项时容易以为：大家都是 JSONL，写一个通用解析器再「上传」即可。  
**本机核对后的结论相反：路径、文件布局、事件模型和「工具结果在不在同一文件里」都不同。**  
因此采集必须是 **按源适配器（source adapter）**，先归一成内部会话模型，再入库 / 以后再上传。

下面两条都在本机真实存在（2026-11-18 抽查）。

### 4.1 WorkBuddy

**落盘（本机已见；完整表见深潜文）**

```text
~/.workbuddy/projects/<project-slug>/<session-uuid>.jsonl          # 主 transcript
~/.workbuddy/projects/<project-slug>/<session-uuid>/tool-results/ # 大工具输出溢出（部分会话）
~/.workbuddy/projects/<project-slug>/<session-uuid>/subagents/    # 子代理（部分会话）
~/.workbuddy/workbuddy.db                                         # 会话索引 / session_usage
```

- 主证据仍是 **project 下的会话 jsonl**；但不是「永远只有一个文件」  
- `project-slug`：工作区绝对路径去前导 `/`，`/` → `-`（本机例：`Users-azo-Work-EMPOWER-kjbpmvue`）

**事件模型（主 jsonl 内通常齐：调用 + 结果）**

常见 type：`message`、`function_call`、`function_call_result`、`reasoning`、`file-history-snapshot`、`ai-title`、`credit-usage`、`session-meta` 等。

| 记录 type | 含义（落地含义） |
| --- | --- |
| `message` | 用户/助手对话；`role` + `content[]`（如 `input_text` / `output_text`） |
| `function_call` | 工具调用**独立成行**（`name`、`callId`、参数等） |
| `function_call_result` | 工具结果**独立成行**，用 `callId` 对齐 |
| `reasoning` | 思考过程 |
| `file-history-snapshot` | 文件快照元数据 |
| `ai-title` | 会话标题 |
| `credit-usage` | 积分/计费事件（花费信号） |

用量在 `providerData.usage` / `function_call` 的 usage 上（camelCase / snake_case 都要容忍）；汇总还可对照 `workbuddy.db` 的 `session_usage`。

**对采集的含义**

- 相对 Cursor，**工具结果在主 jsonl 里成对出现**，时间线好拼；大输出再读 `tool-results/`  
- 仍要按 `type` 分支解析，并处理可选的 `subagents/`  
- 版本差异用宽松读取 + 测试夹具，不要写死一种 schema

### 4.2 Cursor

**落盘（本机已见）**

```text
~/.cursor/projects/<project-slug>/agent-transcripts/<session-id>/<session-id>.jsonl
~/.cursor/projects/<project-slug>/agent-transcripts/<session-id>/subagents/<subagent-id>.jsonl
```

本仓库对应 slug 例：`Users-azo-Workspace-ts-ai-agent-project`。

**事件模型（与 WorkBuddy 明显不同）**

抽查本会话 transcript：主文件记录以 `role` + `message` 为主（`user` / `assistant`），另有 `type: turn_ended`（含 `status` / `error`）。  
助手 `message.content` 里可见 `text` 与 `tool_use` 块——**工具调用嵌在 message 里**，而不是 WorkBuddy 那种顶层 `function_call` 行。

| 点 | Cursor（agent-transcripts） | WorkBuddy |
| --- | --- | --- |
| 文件布局 | 每会话一个**目录** + 主 jsonl + `subagents/` | 主 jsonl 在 project 下；可选同 uuid 目录（`tool-results/` / `subagents/`） |
| 对话 | `role` + `message.content[]` | `type:message` + `role` + `content[]` |
| 工具调用 | 常在 content 的 `tool_use` | 顶层 `function_call` 行 |
| 工具结果 | 主 transcript **常不带**；本机样例 `tool_result`=0 | 同文件 `function_call_result`（齐全） |
| 子代理 | `subagents/*.jsonl`，需显式关联 | 部分会话也有 `subagents/` |
| 结束信号 | `turn_ended`（含错误文案） | 无同名事件；可用 `sessions.status` / 业务规则 |
| Token/费用 | agent JSONL 本机**未见** usage | JSONL usage + `credit-usage` + `workbuddy.db` |
| 另一套真相源 | Composer/侧栏在 `state.vscdb`（v1 **不做**） | 索引库辅助，主源仍是 jsonl |

**对采集的含义**

- Cursor：至少处理 **主会话 + subagents**；接受结果/花费更稀，缺就标 `unknown`  
- Cursor IDE Composer（`state.vscdb`）是**另一条产品面**，体积大、无稳定公开 schema；v1 **只吃 agent-transcripts**  
- WorkBuddy：主 jsonl 优先；溢出结果与子代理按需二次关联  

### 4.3 并排对照（采集策略）

| 维度 | WorkBuddy | Cursor Agent JSONL | 统一策略 |
| --- | --- | --- | --- |
| 扫描根 | `~/.workbuddy/projects` | `~/.cursor/projects/*/agent-transcripts` | 每源一个 `scan()` |
| 会话身份 | 文件名 uuid | 目录名 / 主 jsonl stem | 内部 `source + externalId` |
| 解析 | 按 `type` 分流 | 按 `role` / `turn_ended` + content blocks | 每源一个 `parse()` → 统一 Session |
| 工具结果 | 同文件 join `callId`；大输出读 `tool-results/` | 主文件常缺失；扫 `subagents/` 仍可能不够 | 适配器内尽量补全，缺则 `unknown` |
| Token/费用 | usage + credit + 可选 DB | JSONL 常无 | 有则映射；无则留空，打分仍可跑 |
| 上传/入库 | 禁止把原始异构行当唯一真相 | 同左 | **先归一，再写入本机库**；远期上传只传归一包 |

### 4.4 设计推论（务必带着做）

1. **没有通用「jsonl 导入」**——只有 `WorkBuddyAdapter` / `CursorAdapter`（以后再加源）。  
2. **内部要有稳定的 Session 模型**（对话步、工具步、文件触点、用量、结局），与任何一家厂商的行格式解耦。  
3. 「上传到共享的地方」= 上传**归一后的会话包**（再加源元数据：`source`, `sourceVersion`, 原始路径校验和），而不是上传各家原始目录镜像。  
4. 实现顺序先 WorkBuddy：同文件证据链完整，更容易先跑通「时间线 + 打分」；Cursor 作为第二适配器，专门处理 subagents 与结果缺失。  
5. 适配器必须 **只读** 源目录，绝不写回 `~/.workbuddy` / `~/.cursor`。

---

## 5. 内部会话形状（已敲定，2026-11-23）

实现时可落成 TypeScript 类型；字段意图如下。词汇见根目录 `GLOSSARY.md`（会话 / 时间线事件 / 评分）。

### 5.1 会话（列表 / 卡片）

| 字段 | 意图 |
| --- | --- |
| `id` | 本系统 id |
| `source` | `workbuddy`（v1）；以后可加 `cursor` 等 |
| `externalId` | 源侧会话 id |
| `title` | 标题（可空） |
| `workspacePath` | 工作区绝对路径（能解析到就填） |
| `startedAt` / `endedAt` | 起止时间 |
| `score` | 见下；未打分可为空 |
| `importMeta` | 原始路径、导入时间、适配器版本 |

`projectSlug` 若适配器能提供可作辅助，**对外/UI 优先 `workspacePath`**。

### 5.2 时间线 `timeline[]`（详情，按时间有序）

| 类型 | 字段意图 |
| --- | --- |
| `message` | `role`, `text` |
| `tool_call` | `name`, `argsSummary`, `callId` |
| `tool_result` | `callId`, `status`, `outputSummary` |
| `file_touch` | `path`, `op`——能从工具参数/快照推断则填，推不出则无此条 |
| `usage` | tokens / credit 等（源里有则填） |
| `outcome_signal` | 成败线索（如错误文案）；没有则无 |

**v1 明确不做：** 独立的 `reasoning` / 思考气泡（WorkBuddy 源里可有，适配器不写入时间线）。

### 5.3 评分 `score`

| 字段 | 意图 |
| --- | --- |
| `value` | 1–5 |
| `tags` | 可多选：成功 / 翻车 / 太贵 / 跑偏 / 中途重来 / 可用但需手改 |
| `rationale` | 一句话理由 |
| `by` | `ai` \| `human`（人改过的为最终分） |
| `model` | 可选 |

原始 jsonl 可旁路存档（可选），**产品逻辑只信归一后的会话**。

---

## 6. 技术草图（非实现承诺）

```text
[WorkBuddy 目录]──► WorkBuddyAdapter.scan/parse ──┐
                                                  ├─► Session ──► SQLite
[Cursor 目录]─────► CursorAdapter.scan/parse ─────┘         │
                                                            ├─► 打码 ──► DeepSeek 打分
                                                            └─► 本机 Web UI（时间线 / 对比）
```

- 语言：TypeScript  
- 库：SQLite  
- UI：本机 HTTP + 浏览器  
- 打分：DeepSeek API（开发时注入 Key）  

---

## 7. 明确不在 v1

- 组织级「一眼看清全员」  
- 版本管理 / 发布态势看板  
- 手写编码 / IDE 键位级轨迹  
- 无 API、完全本地小模型打分  
- 写回或「恢复」各代理自己的会话状态  

---

## 8. 开放问题（实现期再钉）

- Cursor 在仅有 transcript、缺少 usage 时，花费展示是「未知」还是从别处补（如 `store.db`）——v1 倾向 **未知**  
- 打码规则的具体词表与误伤率  
- 归一包的版本号与向前兼容策略（为以后「上传到共享处」预留）  

---

## 9. 本机核对摘记

| 项 | 值 |
| --- | --- |
| 核对日 | 2026-11-18 |
| WorkBuddy 根 | `~/.workbuddy/projects`（本机有大量 `*.jsonl`） |
| Cursor 根 | `~/.cursor/projects/.../agent-transcripts` |
| WorkBuddy 样例会话 | `.../51b66da7-52fb-45e7-afec-81ea2830e2f6.jsonl`（同文件含 message + function_call + function_call_result） |
| Cursor 样例会话 | `.../428744e5-.../428744e5-....jsonl`（role/message + turn_ended；旁路 `subagents/*.jsonl`） |

---

## 10. 结论

产品楔子清晰：**个人本机黑匣子 + AI 打分 + 自评对比**。  

工程上真正要敬畏的，不是 UI，而是 **编码代理会话落盘的异构性**——各家路径、事件粒度和结果完整性都不同。v1 成败取决于是否老老实实做 **分源适配器 → 统一 Session → 再存储/上传**，而不是幻想一份通用日志格式。
