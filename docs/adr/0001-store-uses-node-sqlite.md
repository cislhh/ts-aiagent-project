# 本机库使用 Node 内置 SQLite

个人本机、单进程宿主、不想背 native 插件。Node 24 已带实验性 `node:sqlite`（`DatabaseSync`），足够 v1 读写会话与评分。换引擎的成本高，故记为 ADR。

**Considered Options**: `better-sqlite3`（成熟但要编译）、远程 Postgres（违背本机库）、JSON 文件（难查对比）。选内置 SQLite。
