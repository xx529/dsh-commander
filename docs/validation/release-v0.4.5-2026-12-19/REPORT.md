# v0.4.5 发版与 DSH 0.3.0-rc3 隔离验证 · 2026-12-19

- 范围：回写 DSH 0.3.0-rc3 隔离验证通过文档 → 功能提交 → `chore: release v0.4.5` → 全量验证 → 构建 Release tarball/资产 → push master 与 tag → 创建 GitHub Release。
- 结论：**发版与推送完成**；版本 `0.4.5`，tag `v0.4.5`，GitHub Release 已创建（非 draft / 非 prerelease）；按硬边界**未安装到当前 desktop profile、未改当前 DSH 安装/`~/.dsh`**。
- 隔离验证：第 2 轮统一隔离验证（task_mxugp2okc95c96，报告 `/Users/lzx/Documents/research/2026-12-19-DSH-0.3.0-rc3-8插件隔离验证/report.md`）8/8 插件全部通过，本插件看板 UI 与 create→dispatch→confirm→report→accept 完整流程通过；证据与范围见 `docs/validation/dsh-0.3.0-rc3-compat-2026-12-19/REPORT.md` 第 3.1 节。

## 1. 版本与提交

| 项 | 值 |
|---|---|
| 版本 | `0.4.4` → **`0.4.5`**（patch；适配 DSH 0.3.0-rc3） |
| 功能提交 | `be6ced0b2391c09e8f9f79d9ac130ec093b38843` `fix: 适配 DSH 0.3.0-rc3（AgentToolRegistry / uiSession.sessionStatus / engines）` |
| 发版提交 | `154a381c8f65edf184d279397b3c437a4c8a5818` `chore: release v0.4.5`（`packages/dsh-commander/package.json` version + `CHANGELOG.md`） |
| tag | `v0.4.5`（annotated，对象 `74cf72d8c905506276a366b3b08ead1c25ac0768`，指向 `154a381c8f65edf184d279397b3c437a4c8a5818`） |
| 分支 | `master`（`42b5ee5..154a381c8f65edf184d279397b3c437a4c8a5818` 已推送） |
| GitHub Release | https://github.com/xx529/dsh-commander/releases/tag/v0.4.5 |

## 2. 本轮改动摘要

- Host：`AgentToolRegistry` + `ctx.tools.include` + 按 Agent `set(agent, names)`，覆盖加载/绑定/换任/`agent/created`；DSH 0.2.x 保留 `when` 回退；`engines.dsh` 放宽为 `>=0.2.0-rc.2 <0.4.0`。
- Client：适配 rc3 独立 `uiSession.sessionStatus` 服务（`ctx.get` + 动态 inject），保留旧版普通属性回退。
- 测试/文档：新增 Host/客户端回归测试与契约/交接/验证文档更新；README/AGENTS 回写「已在 DSH 0.3.0-rc3 隔离 profile 实机验证通过（2026-12-19）」。
- 保持未提交：仓库原有未跟踪 `prototype/project-dimension/`。

## 3. 质量门禁

| 项 | 结果 |
|---|---|
| `pnpm --filter dsh-commander typecheck` | PASS（host + client） |
| `pnpm --filter dsh-commander test` | **1183/1183 PASS**，0 fail |
| `pnpm --filter dsh-commander build` | PASS（host / client / window） |
| `pnpm --filter dsh-commander build:native` | PASS（cargo release + ad-hoc 重签） |
| `node tools/dev/verify-bundle.mjs packages/dsh-commander/lib/client.js dsh-commander` | `ok: true`，sizeBytes 1059851 |

构建产物 SHA-256：

```text
01158c65f5256e29e0b03f19b41ddd7bfb49c16ee6e683d742521d267e994871  lib/host/index.js
e3515dbb5742a714c8e15bd4519afcac2a3196ed4d5605344ebe1dc09fb3e5d8  lib/client.js
04d9bb97a994c9840a3629524ba69b1c326098abd5fa435f4939a23a25e7a8f4  lib/window.js
07ac6104de6ca8a05ca9925329189126f856c86b08f08f8f0a6bcb6d5370aed0  native/dist/darwin-arm64/dsh-commander-shell
```

## 4. Release 资产

| 资产 | 大小 | SHA-256 |
|---|---:|---|
| `dsh-commander-0.4.5-release.tgz` | 3,094,057 | `9722c898f57e9348b728e14fbbeea0ddf0c98a53823e5e28ee00832311877174` |
| `dsh-commander-shell-darwin-arm64` | 5,799,664 | `07ac6104de6ca8a05ca9925329189126f856c86b08f08f8f0a6bcb6d5370aed0` |
| `dsh-commander-shell-darwin-arm64.sha256` | 99 | — |

- tarball：`npm pack --ignore-scripts` → 解包删除 `scripts.prepare` → 重新打包；108 个文件，`package.json` 版本 `0.4.5`、`engines.dsh: >=0.2.0-rc.2 <0.4.0`、无 `scripts.prepare`。
- GitHub Release 资产已核对 3 项，`isDraft=false`、`isPrerelease=false`。

## 5. 边界与后续

- 未安装到当前 desktop profile；未修改当前 DSH 安装、`~/.dsh` 或其他插件仓库。
- 观察项：统一隔离验证强制终止进程组时 `native/supervisor.js` 出现一次终止阶段 EPIPE（非阻塞、非本次适配引入，后续可单任务加固）。
- 本轮回写/发布文档提交后，除原有未跟踪 `prototype/project-dimension/` 外工作树干净。
