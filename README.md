# ts-ai-agent-project

本机个人用的 **编码代理可观测性** 工具：把 Cursor / WorkBuddy 的一次 AI 会话捞进本机库，拆开回看，用 DeepSeek 自动打分，再跟自己的历史对比。

> 现状：产品范围已在研究阶段锁定，实现尚未开始。基础研究见 [`research/foundational-research.md`](research/foundational-research.md)。

## 要解决什么

Agent 聊完就散——很难回答：这次到底改了啥、跑了啥命令、花了多少、算成功还是翻车。  
这个仓库要做的是给每次 AI 干活装一个**黑匣子**：可回放、可打分、可对比。

## v1 做什么 / 不做什么

| 做 | 不做（延后） |
| --- | --- |
| 个人本机，扫目录勾选导入 | 公司大盘、组织监控 |
| 只记 AI agent 会话 | 手写代码 / 全量 IDE 轨迹 |
| 时间线：对话 · 文件 · 命令 · 花费 · 结果 | 桌面壳、全自动后台同步 |
| DeepSeek 自动打分（人可改） | 完全不出网的本地小模型打分 |
| 个人分数 / 花费 / 成败对比 | 版本管理态势看板 |

实现顺序：**先 WorkBuddy 适配器，再 Cursor**。

## 关键设计点：代理并不同构

Cursor 和 WorkBuddy **都会在本机落 jsonl**，但路径、目录布局、事件模型差得很远：

- **WorkBuddy**：`~/.workbuddy/projects/<slug>/<session>.jsonl` —— 主文件里调用/结果成对；另有可选 `tool-results/`、`subagents/`、`workbuddy.db`  
- **Cursor**：`~/.cursor/projects/<slug>/agent-transcripts/<session>/` —— 工具调用嵌在 `message` 里；主 transcript 常**没有**工具结果与 token；Composer/侧栏另在 `state.vscdb`（v1 不做）  

因此不能写「通用 jsonl 导入」。正确做法是：

```text
分源适配器（只读扫描 + 解析）→ 统一 Session 模型 → 本机 SQLite
                                      ↓
                         打码后 DeepSeek 打分 → 本机 Web UI
```

远期若「上传到共享处」，上传的是**归一后的会话包**，不是各家原始目录。路径与事件表见采集深潜。

## 技术方向

- TypeScript  
- 本机 SQLite  
- 本机小网站（浏览器打开）  
- 打分：DeepSeek API（Key 由使用者配置）  

## 怎么跑

```bash
pnpm install
pnpm test
pnpm typecheck

# 可选：DeepSeek 自动打分
export DEEPSEEK_API_KEY=sk-...

pnpm start
# 打开 http://127.0.0.1:8787
# 本机库默认：~/.coding-agent-observability/store.sqlite
```

环境变量：

| 变量 | 作用 |
| --- | --- |
| `DEEPSEEK_API_KEY` | 导入后自动打分；不设也能导入 |
| `CAO_STORE_PATH` | 覆盖本机库路径 |
| `WORKBUDDY_CONFIG_DIR` | 覆盖 WorkBuddy 根目录（默认 `~/.workbuddy`） |
| `PORT` | 宿主端口（默认 `8787`） |

## 当前代码

已落地 v1 本机宿主：WorkBuddy 采集适配器 → 本机 SQLite 库 → 导入/时间线界面 → 打码后 DeepSeek 打分 → 人改分 → 个人对比。Cursor 适配器仍延后。

## 文档

| 文档 | 内容 |
| --- | --- |
| [`research/foundational-research.md`](research/foundational-research.md) | 产品共识、v1 边界、代理异构结论、内部 Session 草图 |
| [`research/coding-agent-session-capture.md`](research/coding-agent-session-capture.md) | 采集深潜：各代理路径、事件类型、易/难抽取对照 |
| [`AGENTS.md`](AGENTS.md) | 本仓库给 agent 用的导航入口 |

## 许可

尚未选定；代码落地时再补。
