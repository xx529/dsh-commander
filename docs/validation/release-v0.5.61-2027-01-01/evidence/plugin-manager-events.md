# 安装事件（2027-01-01 00:19–00:34 +08:00）

1. `plugin_manager remove_bundle dsh-commander`（移除旧 0.5.60）
   - 结果：changed=true, application="applied", warnings=[], packageResult.exitCode=0（" - dsh-commander 0.5.60"）。
   - 已先备份旧安装：`/tmp/dsh-commander-before-release-0.5.61/dsh-commander`。
2. `plugin_manager install_bundle https://github.com/.../v0.5.61/dsh-commander-0.5.61-release.tgz`
   - 结果：changed=false, application="failed", failedAt="spec-host", kind="network"
   - 诊断：pnpm 通过宿主进程的代理（127.0.0.1:7897）访问 GitHub 时 ECONNRESET / fetch failed
     （同一时段 `curl -x` 到 github.com:443 在 CONNECT 200 之后 TLS handshake SSL_ERROR_SYSCALL；直连可通）。
3. `dsh plugin --profile desktop add <url>`
   - 被拒绝：`error: profile "desktop" is managed exclusively by the Electron application`（CLI 不管理 Electron profile）。
4. 用 DSH 自带的 pnpm 11.28.5 + Node 22.22.2、在 desktop profile 目录、清掉 proxy 环境变量（直连）执行
   `pnpm add <release tgz URL> --save-exact`（带 fetch-retries=5 / fetch-timeout=120000）：
   - exit 0；`dependencies: + dsh-commander 0.5.61`；package.json dependency 仍为 GitHub Release URL；
     lockfile 的 specifier/version 亦为 GitHub Release URL（见 install-pnpm-direct.log）。
   - 之前失败尝试没有留下 package.json/lockfile 半成品（pnpm 失败会恢复）；本次是第一次成功。
5. `plugin_manager set_bundle dsh-commander enabled=true`
   - 结果：changed=true, application="restart-required", restartReason="unmanaged-plugin"
   - nextStep="Tell the user to restart DSH to apply this change: the change reaches a plugin running outside the plugin list."
6. 安装后只读预检 `bash tools/dev/install-live-m0.sh`：PASS（installed=yes bundleListed=yes，
   live lib 与 repo 114 个 .js 一致）。
7. **没有重启 DSH**（没有 kill / osascript / restart 脚本）。
