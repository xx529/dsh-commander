# Changelog

本文件记录 dsh-commander 的版本变更摘要；各项改动的验证证据见 `docs/validation/` 下对应报告。

## 0.4.1 — 2026-12-14

### 修复

- 人工依赖变更静默 context 注入 `[task-dependencies-changed]`：人工修改任务依赖后，在下一次对话注入静默 context（含 before/after/added/removed 等），且不触发模型回复（`1f3ccc7`）。
- 看板列内滚动/裁剪后依赖连线按实际可见卡片重算：只连接两端完整可见的卡片、无悬空线；筛选与清空筛选后同步重算（`0340cde`）。

## 0.4.0 — 2026-12-14

### 存储

- 业务表（`tasks` / `dispatches` / `sessions` / `workspaces` / `board_edits`）迁移至 SQLite：
  `<DSH_HOME>/storages/commander/commander.sqlite3`（`node:sqlite`，WAL，事务写）。
  现有 JSON 数据自动迁移并保留备份；`config` 继续使用 per-record JSON；删除无写入方的 `commands` 死表。
- 新增迁移/修复脚本 `scripts/migrate-json-to-sqlite.mjs`。
- `.gitignore` 忽略 SQLite 运行数据文件（`*.sqlite3` / `-wal` / `-shm` / `-journal` / `.lock`）与插件测试产物。

### 本批修复（9 项）

- 注入标题轮次位置统一为「类型 · 任务名 · 第 N 轮」（`609e616`）
- steer 注入改为普通用户消息呈现并保留审计元信息（`80626c8`）
- 人工改动依赖是否注入 context 的检查结论记录，只查不改（`cc86d0f`）
- 任务依赖上限从 5 放宽到 20（`0c3ce0e`）
- 看板筛选后依赖连线按当前可见卡片重算（`c5115aa`）
- 看板工作区名称缺失时回源解析并兜底展示，不再裸露 workspaceId（`e557690`）
- 看板取消后卡片立即移出活跃列表并保持多端一致（`f10abe4`）
- 回收站支持恢复已取消任务并重算下游（`7b9bd39`）
- 桌面壳与 DSH 内看板未读状态统一由 Host 单源同步（`5805e92`）
