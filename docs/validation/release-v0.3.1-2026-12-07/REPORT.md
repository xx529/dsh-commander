# dsh-commander v0.3.1 发布与 Desktop 安装记录（2026-12-07）

> 任务：任务板关联高亮改造（外框统一虚线 + 悬停整组高亮 + 关系可注册）发版 0.3.1 并安装到 Desktop profile。
> 工作区：`/Users/lzx/Documents/GitHub/dsh-commander`，分支 `master`。
> 边界：除版本号外未改代码逻辑；Host / 路由 / 存储 / SSE 未动；未擅自重启 DSH。

## 1. 提交、tag 与 Release

| 项 | 值 |
|---|---|
| 发布提交 | `644e62b`（`feat(board): 任务板关联高亮：外框统一虚线 + 悬停整组高亮 + 关系可注册 (v0.3.1)`） |
| 基线 | `a7300ec`（v0.3.0） |
| 分支 | `master` → `origin/master`（快进推送） |
| Tag | annotated `v0.3.1`，tag object `90bc5e38dd964ae2fc354a873e769d8f8aa21a47`，指向 `644e62b6af6deec669d62398c4d7ad989315e64a` |
| Release | https://github.com/xx529/dsh-commander/releases/tag/v0.3.1 |

`git ls-remote` 核对：`refs/heads/master` 与 `refs/tags/v0.3.1^{}` 均为 `644e62b`。

## 2. 门禁

| 项 | 结果 |
|---|---|
| `pnpm --filter dsh-commander typecheck` | PASS |
| `pnpm --filter dsh-commander test` | 846/846 PASS |
| `pnpm --filter dsh-commander build` | PASS（host + client + window） |
| `pnpm --filter dsh-commander build:native` | PASS（cargo release，0.65s，5 个既有 warning） |
| `node tools/dev/verify-bundle.mjs lib/client.js dsh-commander` | `ok: true`，`sizeBytes: 837721` |

## 3. 发布资产

| 资产 | 大小 | SHA-256 |
|---|---|---|
| `dsh-commander-0.3.1-release.tgz` | 2,937,373 | `ba92c9718c3f2dc2f1a59eb79697bb47d0e383e44668b9523f56c7969115ef53` |
| `dsh-commander-shell-darwin-arm64` | 5,799,664 | `1c5c6e67e7ae715537d386ae223568c8b4331c174a581144f17931aa5e52f4c2` |
| `dsh-commander-shell-darwin-arm64.sha256` | 99 | 内容即上一行 `shasum` 输出；文件自身 SHA-256 `e762b659a6969181a9d399240cb50c3688596177ee527c1056c6d4e69ce260d5` |

Tarball 内核对（86 files）：

- `package.json`：`version=0.3.1`，`scripts.prepare` 已移除；
- `lib/client.js` = `1967749014b22e611dafcbe49fbf7450c18c84e01a4335b70ae0d0e604b4a592`；
- `lib/window.js` = `4b619034542419aab3d780f194643708b9a04374c26093492c13225844970036`；
- `lib/host/index.js` = `c6108825e2c0ecbec7c2f127d12072222d7ede5a1902d4290e237dfd77e37185`（Host 本轮未改）；
- native shell = `1c5c6e67…52f4c2`（native 源码本轮未改，与 v0.3.0 资产相同）。

GitHub Release 资产 digest 与本地一致；用 release URL 重新下载后，tgz 与 native shell 与本地构建件逐字节一致。

## 4. Desktop profile 安装

备份：`/tmp/dsh-commander-before-v0.3.1-20261207-153529/`（0.3.0 包 + profile `package.json` + `pnpm-lock.yaml`）。

| 项 | 安装前（0.3.0） | 安装后（0.3.1） |
|---|---|---|
| profile 依赖 spec | v0.3.0 release tgz | **`https://github.com/xx529/dsh-commander/releases/download/v0.3.1/dsh-commander-0.3.1-release.tgz`** |
| `node_modules/dsh-commander` version | 0.3.0 | **0.3.1**（无 `prepare`） |
| `lib/client.js` SHA-256 | — | **`19677490…4a592`** |
| `lib/window.js` SHA-256 | — | **`4b619034…70036`** |
| `lib/host/index.js` SHA-256 | — | `c6108825…37185`（未变） |
| native shell SHA-256 | — | **`1c5c6e67…52f4c2`** |
| profile `pnpm-lock.yaml` | v0.3.0 specifier | **v0.3.1 specifier + integrity** |

一致性：

- profile lock 的 `integrity` 为 `sha512-hr3G7+qfVq5iY+ov0qkoyU9RF7GMFddLeoU7K30FbrqOn2Xa+N8YvobL4ORrpklmMZiY94i2Fk9G4ADN/Ibegw==`，与本机 release tarball 的 SHA-512 一致；
- `diff -qr` 对比 release tarball 解包目录与安装目录，**无差异**；
- 安装目录四个产物 SHA-256 与发布构建/Release tarball 逐项一致。

安装器结果：`version=0.3.1`、`enabled=true`、`application=restart-required`（`restartReason=unmanaged-plugin`）。pnpm 下载阶段出现一次 `ECONNRESET` 自动重试后成功，最终退出码 0。

## 5. 健康检查

安装后（未重启 DSH）：

| 端点 | 结果 |
|---|---|
| `GET /commander/health` | **200**，`ok=true`，`panel=present`，`binding=bound`，`nativeShell=running`（pid 67609） |
| `GET /commander/state` | **200**，`tasks=41`、`rev=8`、`counts` 正常返回 |

Host 的 `timeline.applyStartedAt=2026-12-07T15:36:16+08:00`，`processStartedAt=09:14:17`：说明插件 apply 在进程内完成，**未重启进程**。

## 6. 生效方式（未擅自重启）

- **主页面**：`Cmd+Shift+R` 硬刷新，加载新的 `lib/client.js`；看板关联高亮改造从刷新后的页面开始生效。
- **原生浮窗**：关闭后重新打开，加载新的 `lib/window.js`。
- 安装器返回 `restart-required`，但本轮没有重启 DSH；若之后需要让插件清单外的运行副本完全替换，由用户自行选择时机重启。
- Host/路由/存储/SSE 本轮无改动，刷新不会影响任务数据。

## 7. 复现命令

```bash
# 构建与门禁
pnpm --filter dsh-commander typecheck
pnpm --filter dsh-commander test
pnpm --filter dsh-commander build
pnpm --filter dsh-commander build:native
node tools/dev/verify-bundle.mjs packages/dsh-commander/lib/client.js dsh-commander

# Release tarball（移除 prepare 后重打）
WORK=/tmp/dshc-release-031-$(date +%Y%m%d-%H%M%S)
mkdir -p "$WORK/raw" "$WORK/unpack" "$WORK/assets"
cd packages/dsh-commander
npm pack --ignore-scripts --pack-destination "$WORK/raw"
tar -xzf "$WORK/raw/dsh-commander-0.3.1.tgz" -C "$WORK/unpack"
python3 - "$WORK/unpack/package/package.json" <<'PY'
import json, sys
p = sys.argv[1]
d = json.load(open(p, encoding='utf-8'))
d['scripts'].pop('prepare', None)
json.dump(d, open(p, 'w', encoding='utf-8'), ensure_ascii=False, indent=2)
PY
cd "$WORK/unpack/package"
npm pack --ignore-scripts --pack-destination "$WORK/assets"
mv "$WORK/assets/dsh-commander-0.3.1.tgz" "$WORK/assets/dsh-commander-0.3.1-release.tgz"

# 原生壳资产
cp packages/dsh-commander/native/dist/darwin-arm64/dsh-commander-shell "$WORK/assets/dsh-commander-shell-darwin-arm64"
cd "$WORK/assets" && shasum -a 256 dsh-commander-shell-darwin-arm64 > dsh-commander-shell-darwin-arm64.sha256

# Release
gh release create v0.3.1 --verify-tag --title "dsh-commander v0.3.1" --notes-file "$WORK/release-notes.md" \
  "$WORK/assets/dsh-commander-0.3.1-release.tgz" \
  "$WORK/assets/dsh-commander-shell-darwin-arm64" \
  "$WORK/assets/dsh-commander-shell-darwin-arm64.sha256"
```

安装（本轮已执行）：

```text
plugin_manager remove_bundle dsh-commander
plugin_manager install_bundle https://github.com/xx529/dsh-commander/releases/download/v0.3.1/dsh-commander-0.3.1-release.tgz
```

## 8. 回退

1. 重装 v0.3.0 release tarball：
   `https://github.com/xx529/dsh-commander/releases/download/v0.3.0/dsh-commander-0.3.0-release.tgz`
2. 或停 DSH 后用备份 `/tmp/dsh-commander-before-v0.3.1-20261207-153529/` 覆盖 `node_modules/dsh-commander`、`package.json`、`pnpm-lock.yaml`，再启动。
