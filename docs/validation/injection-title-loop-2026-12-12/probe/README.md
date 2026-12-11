# 注入标题桥 loop / 负载探针

用真实 `lib/client.js` + React 19 + 无头 Chromium 复现两件事：

1. `case=storm`：页面无关文本每批 mutation（模拟流式输出/打字机插件）时，旧桥会不会
   每批都做全页扫描并给每张卡重写标记属性；
2. `case=hostile`：页面存在一个反复把标题改回默认值的“共写者”时，旧桥会不会和它
   在 microtask 里互相改写。

## 运行

```bash
cd /tmp && mkdir -p title-loop-probe && cd title-loop-probe
# 把本目录的 entry.tsx / index.html 复制进来
ln -s <旧版>/lib/client.js old.js
ln -s <新版>/lib/client.js new.js
NODE_PATH=<repo>/packages/dsh-commander/node_modules \
  npx --yes esbuild entry.tsx --bundle --outfile=app.js --format=iife \
  --define:process.env.NODE_ENV='"production"'
python3 -m http.server 8766
# 用浏览器打开：
#   http://127.0.0.1:8766/?bundle=old&case=storm&cards=100&ms=1500
#   http://127.0.0.1:8766/?bundle=new&case=storm&cards=100&ms=1500
#   http://127.0.0.1:8766/?bundle=old&case=hostile&cards=1
#   http://127.0.0.1:8766/?bundle=new&case=hostile&cards=1
# 页面把结果写到 window.__result。
```

旧版产物用 `git show 8e99189^:packages/dsh-commander/src/client/injection-titles.ts`
回填后 `pnpm --filter dsh-commander build:client` 得到；新版用当前工作区构建。

结果见上级目录 `probe-results.json`。`storm` 的批次数是探针用 `MessageChannel`
能做到的上限，用于放大差异；真实流式通常是每秒几十批，但旧桥每批的 O(卡片数)
写入按同一比例放大。
