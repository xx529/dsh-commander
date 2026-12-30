// 设计示意数据：任务标题/工作区/真实评论取自 2026-12-30 的只读本地快照；
// 其余数值与追加评论是「示意值」，用于展示状态，不代表真实记录。截图会标注「设计预览 · 示意数据」。
const at = (hhmmss) => Date.parse(`2026-12-30T${hhmmss}+08:00`)
export const NOW = at('18:05:00')

const WS = { commander: '425e43bd-708a-4781-828f-a4d9cb7350e8', research: 'c5980907-a6e6-4552-9f3f-10e336f9fbf2' }

export const TASKS = [
  {
    id: 'task_my9wtpfu111dbf',
    title: '设计任务卡元信息 chip 的悬停浮窗内容',
    status: 'review',
    workspaceId: WS.commander,
    workspaceName: 'dsh-commander',
    requirement: '任务卡元信息 chip 交互',
    priority: 'normal',
    round: 1,
    primarySessionId: 'session-6f8b4770-469e-428e-9746-1f3769feecfb',
    primarySessionTitle: '任务卡元信息 chip 悬停浮窗设计',
    createdAt: at('15:20:00'),
    statusEnteredAt: at('17:34:40'),
    updatedAt: at('17:34:50'),
    roundStartedAt: at('17:06:00'),
    roundEndedAt: at('17:34:40'),
    acceptanceCount: 7,
    evidenceInsufficientCount: 0,
    reportOutcome: 'delivered',
    capability: { status: 'applied', enabledCount: 24, disabledCount: 160 },
    sessionContext: { pct: 68, usedTokens: 87_040, windowTokens: 128_000 },
    sessionMembers: { subagents: 3, teammates: 1 },
  },
  {
    id: 'task_my9wtpfu222dbf',
    title: '调研dsh-commander跨实例的Agent协议与架构',
    status: 'running',
    workspaceId: WS.research,
    workspaceName: 'Research',
    requirement: 'dsh-commander 跨实例 Agent 通信选型',
    priority: 'high',
    round: 3,
    primarySessionId: 'session-xxxx-aaaa',
    primarySessionTitle: '跨实例 Agent 协议调研',
    createdAt: at('15:40:00'),
    statusEnteredAt: at('17:52:00'),
    updatedAt: at('17:58:00'),
    roundStartedAt: at('17:52:00'),
    sessionContext: { pct: 41, usedTokens: 52_000, windowTokens: 128_000 },
    runtime: { round: 3, startedAt: at('17:52:00'), elapsedMs: 8 * 60_000 + 42_000, steps: 12, sessionRunning: true, sessionLive: true },
  },
  {
    id: 'task_my9wtpfu333dbf',
    title: '设计任务卡评论区的历史评论展示界面',
    status: 'running',
    workspaceId: WS.commander,
    workspaceName: 'dsh-commander',
    requirement: '任务卡评论区界面与交互',
    priority: 'normal',
    round: 1,
    primarySessionId: 'session-yyyy-bbbb',
    primarySessionTitle: '任务卡评论历史展示设计',
    createdAt: at('17:42:14'),
    statusEnteredAt: at('17:42:30'),
    updatedAt: at('17:45:00'),
    roundStartedAt: at('17:42:30'),
    sessionContext: { pct: 33, usedTokens: 42_000, windowTokens: 128_000 },
    runtime: { round: 1, startedAt: at('17:42:30'), elapsedMs: 14 * 60_000, steps: 5, sessionRunning: true, sessionLive: true },
  },
]

// ===== 真实评论（只读快照，原样） =====
export const REAL_COMMENTS = [
  {
    id: 'cmt_my9xq1zq0d7e5f',
    author: 'user',
    text: '把页面效果图做出来我看看，要与现在的高保真',
    at: at('17:30:48'),
    round: 1,
    requestId: 'req_cmt_my9xq1zql_YkNtIbapioXI',
    status: 'review',
    notifiedAt: at('17:30:48') + 101,
  },
  {
    id: 'cmt_my9xrhkc999dac',
    author: 'commander',
    text: '收到，我安排工作会话基于当前真实界面样式出高保真效果图：覆盖各类 chip 悬停浮窗（含截图这张 review 卡的真实示例），出图后放到任务里给你确认。',
    at: at('17:31:54'),
    round: 1,
    requestId: 'reply-cmt_my9xq1zq0d7e5f-20261230',
    parentId: 'cmt_my9xq1zq0d7e5f',
    status: 'review',
    commanderSessionId: 'session-56f54e37-1e9c-4393-8acf-36b14d7220ef',
  },
]

// ===== 示意评论（同一任务；为展示「多条评论 + 回复」而追加，非真实记录） =====
export const SAMPLE_COMMENTS = [
  ...REAL_COMMENTS,
  {
    id: 'cmt_sample_user_2',
    author: 'user',
    text: '浮窗里没给的字段就别补了，按真实数据来。',
    at: at('17:33:20'),
    round: 1,
    requestId: 'req_sample_user_2',
    status: 'review',
    notifiedAt: at('17:33:20') + 84,
  },
  {
    id: 'cmt_sample_cmd_2',
    author: 'commander',
    text: '好，缺的字段不补。',
    at: at('17:34:05'),
    round: 1,
    requestId: 'req_sample_cmd_2',
    parentId: 'cmt_sample_user_2',
    status: 'review',
    commanderSessionId: 'session-56f54e37-1e9c-4393-8acf-36b14d7220ef',
  },
]

// ===== 很多条评论（示意） =====
const MANY_TEXTS = [
  ['user', '先把评论列表的密度做出来看看：卡片只有 250px 左右宽，别做成博客评论区。'],
  ['commander', '收到。默认显示最新评论，历史多了就在列表内部滚动，输入框固定在下面。'],
  ['user', '作者和时间要一眼能看清，不要只写「3 分钟前」。'],
  ['commander', '时间用绝对时间：今日显示 HH:mm，跨天补月日。完整时间放在 title 与 dateTime 里。'],
  ['user', '指挥官回复怎么跟原评论关联？现在有 parentId 吗？'],
  ['commander', '有。parentId 指向被回复的顶层用户评论；回复不能再被回复，所以缩进只有一级。'],
  ['user', '归档以后还能评论吗？之前那张已取消的卡我也想补一句。'],
  ['commander', '可以，评论写入不校验任务状态；归档卡沿用同一个评论区，打开时再从详情接口取评论。'],
  ['user', '长评论呢？4000 字全展开会把整列撑爆吧。'],
  ['commander', '默认收成 4 行，后面给「展开」；展开后可以「收起」。'],
  ['user', '发送后别把整个输入区关掉了，评论追加到列表里、滚到可见就行。'],
  ['commander', '好，发送成功后保留评论区并聚焦输入框；失败保留草稿并给出重试提示。'],
  ['user', '那我现在发一条新的，你那边会收到并回复吗？'],
  ['commander', '会，评论落库后会通知指挥官；回复进来时如果列表不在底部，会浮出「1 条新回复」。'],
  ['user', '还有一个边界：评论能删除或编辑吗？'],
  ['commander', '现在没有删除/编辑接口；评论只追加，不改写。'],
  ['user', '那同一条命令重试两次会不会重复出现？'],
  ['commander', '不会，requestId 持久幂等；同一条只落一次。'],
  ['user', '好，先按这个方向出效果图，我确认后再派实现。'],
  ['commander', '收到，本轮只出设计文档与高保真图，不改生产代码。'],
]
export const MANY_COMMENTS = MANY_TEXTS.map(([author, text], i) => {
  const parent = author === 'commander' ? `cmt_many_${String(i - 1)}` : undefined
  return {
    id: `cmt_many_${String(i)}`,
    author,
    text,
    at: at('17:07:00') + i * 75_000,
    round: 1,
    requestId: `req_sample_many_${String(i)}`,
    status: 'review',
    ...(parent === undefined ? {} : { parentId: parent }),
    ...(author === 'user' ? { notifiedAt: at('17:07:00') + i * 75_000 + 100 } : {}),
  }
})

export const NEW_REPLY = {
  id: 'cmt_many_new_reply',
  author: 'commander',
  text: '补充：新回复到达时列表不在底部，不要抢滚动位置；只浮出提示，点了再滚到新回复。',
  at: at('17:33:00'),
  round: 1,
  requestId: 'req_sample_many_new_reply',
  parentId: 'cmt_many_18',
  status: 'review',
  commanderSessionId: 'session-56f54e37-1e9c-4393-8acf-36b14d7220ef',
}

// 长评论（示意）
export const LONG_COMMENT_TEXT = [
  '我想到一个边界情况：如果评论是在第 1 轮待验收时写的，任务后来又被继续派发到了第 2 轮，这条评论还要不要显示当时的轮次和状态？',
  '',
  '我的倾向是显示——「第 1 轮 · 评论时待验收」。因为评论本身不改状态，也不随时间线折叠；后来的人看到「第 1 轮」就知道它不是第 2 轮的新意见，避免误读。',
  '',
  '其次，如果一条评论特别长（比如把一整段验收报告贴进来），在 250px 宽的卡片里全展开会把整列撑得很高。默认最多显示 5 行，后面给「展开全文」；点开以后可以再「收起」，展开状态只留在这一次打开里。',
  '',
  '还有一点：如果用户正在列表中间看旧评论，这时指挥官的新回复到了，千万别把滚动位置跳走；只在列表底部浮一个「1 条新回复」，点一下才滚到底。若用户本来就在底部，就直接追加并高亮。',
].join('\n')

export function makeView({ comments, targetStatus = 'review', extra = {} } = {}) {
  const tasks = TASKS.map(task => ({ ...task }))
  const details = {}
  if (comments !== undefined) {
    tasks[0] = { ...tasks[0], comments, ...extra }
  }
  return {
    rev: 1,
    connection: 'live',
    binding: { sessionId: 'sess_align', workspaceId: WS.commander, workspacePath: '/Users/lzx/Documents/GitHub/dsh-commander', model: { provider: 'deepseek', model: 'deepseek-flash' } },
    commanderStatus: 'bound', panel: 'present', counts: { running: 2, review: 1 },
    workspaces: [
      { id: WS.commander, name: 'dsh-commander', path: '/Users/lzx/Documents/GitHub/dsh-commander', allowed: true, summary: '', policy: 'inherit' },
      { id: WS.research, name: 'Research', path: '/Users/lzx/Documents/research', allowed: true, summary: '', policy: 'inherit' },
    ],
    tasks, details,
    workSessions: [], pendingDispatch: null, messages: [], busy: false, lastTurnId: 0,
    ui: { theme: 'follow', entryPosition: 'br' }, sending: false, notice: null, config: null, configLoaded: true,
    boardRead: {}, activity: null, lastEventAt: NOW, rotation: null, formerCommanders: [],
    dependencyDefaultMode: 'done',
  }
}
