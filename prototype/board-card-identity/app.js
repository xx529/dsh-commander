/*
 * 任务卡「身份信息 + 关联高亮」原型逻辑
 *
 * 三套方案共用同一份卡片数据和同一套高亮口径：
 *   A 归属行   —— 需求+工作区一行，会话签与优先级/轮次一行
 *   B 需求眉标 —— 需求在标题上方，工作区/优先级/轮次一行，会话单独一行
 *   C 身份块   —— 需求/工作区/会话三格身份块，优先级/轮次在下方
 *
 * 高亮口径：
 *   - 同需求：requirement 归一化后完全相等的可见卡（≥2 张才生效）
 *   - 同会话：primarySessionId 相同的可见卡（≥2 张才生效）
 *   - 两种关系各自一个视觉通道，叠加时同时出现，但卡片外框永远只有原来那 1px
 *   - 依赖不参与卡片标记，只画卡间 SVG 连线
 *
 * 原型边界：不接 store / SSE，不发请求，不写 localStorage；刷新即还原。
 */
(() => {
  'use strict'

  /* ================================================================ 基础 */

  const params = new URLSearchParams(location.search)
  const variantParam = (params.get('variant') ?? 'A2').toUpperCase()
  const VARIANT = ['A', 'A2', 'B', 'C'].includes(variantParam) ? variantParam : 'A2'
  const themeParam = params.get('theme') === 'light' ? 'light' : 'dark'
  const uiParam = params.get('ui') !== '0'
  const stateParam = params.get('state') ?? 'rest'
  const focusParam = params.get('focus') ?? null
  const dimParam = params.get('dim') === 'strong'

  const root = document.getElementById('app')
  const columnsEl = document.getElementById('columns')
  const relationBar = document.getElementById('relation-bar')
  const depsSvg = document.getElementById('deps')
  const columnsWrap = document.getElementById('columns-wrap')
  const tipEl = document.getElementById('tip')
  const toastEl = document.getElementById('toast')
  const dock = document.getElementById('dock')
  const filterCount = document.getElementById('filter-count')
  const tabCount = document.getElementById('tab-count')

  document.documentElement.dataset.theme = themeParam
  document.body.dataset.ui = uiParam ? '1' : '0'

  const VARIANTS = {
    A: { name: '方案 A · 归属行（第 1 轮）', reqLegend: '同需求：卡面暖色场', sessionLegend: '同会话：顶边紫线', reqMark: 'req', sessionMark: 'session' },
    A2: { name: '方案 A2 · 三行归属（第 2 轮）', reqLegend: '同需求：卡面暖色场', sessionLegend: '同会话：顶边紫线', reqMark: 'req', sessionMark: 'session' },
    B: { name: '方案 B · 需求眉标', reqLegend: '同需求：左缘暖色带', sessionLegend: '同会话：会话行下划线', reqMark: 'req-band', sessionMark: 'session-line' },
    C: { name: '方案 C · 身份块', reqLegend: '同需求：需求格底色', sessionLegend: '同会话：会话格虚线', reqMark: 'req-cell', sessionMark: 'session-stamp' },
  }

  const COLUMNS = [
    { id: 'proposed', label: '待派发' },
    { id: 'running', label: '运行中' },
    { id: 'blocked', label: '受阻' },
    { id: 'review', label: '待验收' },
    { id: 'done', label: '已验收' },
  ]

  const WORKSPACES = {
    commander: { key: 'commander', name: '指挥官', tone: 0 },
    shell: { key: 'shell', name: 'DSH 壳', tone: 1 },
    proto: { key: 'proto', name: '原型', tone: 2 },
    docs: { key: 'docs', name: '文档', tone: 3 },
    test: { key: 'test', name: '测试', tone: 4 },
    archive: { key: 'archive', name: '归档', tone: 5 },
  }

  /** 真实会话显示名 + 完整 ID；空 name = 未命名会话，卡上回退到短 ID。 */
  const SESSIONS = {
    s77: { id: 'sess_7f3a91c2', short: '7f3a', name: '看板关系重构' },
    s88: { id: 'sess_88c2d0b4', short: '88c2', name: '会话共享口径' },
    s91: { id: 'sess_91b5ee08', short: '91b5', name: '关系图例走查' },
    s95: { id: 'sess_95e0a417', short: '95e0', name: '100 卡噪声压测' },
    s101: { id: 'sess_101a3f8c', short: '101a', name: '需求树梳理' },
    s102: { id: 'sess_102f7c55', short: '102f', name: '深色对比度' },
    s103: { id: 'sess_103ab812', short: '103a', name: '依赖覆盖层' },
    s104: { id: 'sess_104d21e9', short: '104d', name: '把看板会话归属与需求归属一次讲清楚' },
    s109: { id: 'sess_109f3a22', short: '109f', name: '' },
    s114: { id: 'sess_114c8d31', short: '114c', name: '多轮续派材料表' },
    s123: { id: 'sess_123a0f67', short: '123a', name: '筛选与高亮叠加' },
    s124: { id: 'sess_124e9b03', short: '124e', name: '状态色对齐' },
    s126: { id: 'sess_126b7d4a', short: '126b', name: '落点虚线' },
    s127: { id: 'sess_127c1e80', short: '127c', name: '列宽持久化' },
    s128: { id: 'sess_128d2f15', short: '128d', name: '回收站批量恢复' },
    s129: { id: 'sess_129e3a76', short: '129e', name: '归档只读详情' },
    s130: { id: 'sess_130f4b87', short: '130f', name: '操作条键盘' },
    s132: { id: 'sess_132a5c98', short: '132a', name: '深色对比度走查' },
    s133: { id: 'sess_133b6d09', short: '133b', name: '能力降级展示' },
    s134: { id: 'sess_134c7e1a', short: '134c', name: '窄列降级' },
    s135: { id: 'sess_135d802b', short: '135d', name: '抽屉返回焦点' },
    s136: { id: 'sess_136e913c', short: '136e', name: '计数一致性' },
  }

  const REQ = {
    identity: '看板 0.3 · 身份与高亮',
    dependency: '看板 0.3 · 依赖连线',
    session: '会话共享口径',
    materials: '多轮续派 · 材料表',
    trash: '回收站关系清理',
    stress: '100 卡噪声压测',
    dispatch: '派发确认与工作区白名单联调（含旧数据迁移）',
    archive: '归档与恢复',
    index: '关系索引维护',
  }

  const PRIORITY = { low: '低', normal: '普通', high: '高', urgent: '紧急' }

  /* ================================================================ 数据 */

  const CURATED = [
    // 待派发
    { id: 'T101', title: '梳理任务卡的身份字段与展示顺序', req: REQ.identity, ws: 'docs', priority: 'high', round: 1, session: 's101', time: '09:12', cap: { enabled: 3, total: 4 }, badges: ['pending'] },
    { id: 'T102', title: '需求名归一化与候选清单去重', req: REQ.identity, ws: 'commander', priority: 'normal', round: 1, session: 's77', time: '09:18', cap: { enabled: 2, total: 3 } },
    { id: 'T103', title: '标题与需求眉标的两行行高对齐', req: REQ.identity, ws: 'proto', priority: 'normal', round: 1, session: 's102', time: '09:24', cap: { enabled: 4, total: 4 } },
    { id: 'T107', title: '依赖连线的起止端口与箭头', req: REQ.dependency, ws: 'shell', priority: 'high', round: 1, session: 's103', time: '09:31', cap: { enabled: 3, total: 5 } },
    { id: 'T123', title: '筛选器与关联高亮的叠加顺序', req: null, ws: 'test', priority: 'normal', round: 1, session: 's123', time: '09:40', cap: { enabled: 2, total: 4 } },

    // 运行中
    { id: 'T104', title: '同需求 / 同会话高亮的叠加规则', req: REQ.identity, ws: 'proto', priority: 'urgent', round: 2, session: 's77', time: '09:36', run: { duration: '38m', steps: 9 }, cap: { enabled: 3, total: 4 }, badges: ['continue'] },
    { id: 'T105', title: '身份行在 180px 窄列的降级', req: REQ.identity, ws: 'shell', priority: 'normal', round: 1, session: 's103', time: '09:42', run: { duration: '12m', steps: 4 }, cap: { enabled: 2, total: 3 } },
    { id: 'T106', title: '会话短 ID、截断与悬停展开', req: REQ.identity, ws: 'commander', priority: 'high', round: 1, session: 's77', time: '09:48', run: { duration: '21m', steps: 6 }, cap: { enabled: 3, total: 4 } },
    { id: 'T108', title: '依赖覆盖层在列滚动时的重算', req: REQ.dependency, ws: 'shell', priority: 'normal', round: 1, session: 's91', time: '09:52', run: { duration: '16m', steps: 5 }, cap: { enabled: 2, total: 4 } },
    { id: 'T111', title: '会话归属口径：primarySessionId', req: REQ.session, ws: 'docs', priority: 'normal', round: 1, session: 's88', time: '09:56', run: { duration: '9m', steps: 3 }, cap: { enabled: 2, total: 5 } },
    { id: 'T112', title: '共享会话计数的统计边界', req: REQ.session, ws: 'test', priority: 'low', round: 1, session: null, time: '10:02', run: { duration: '6m', steps: 2 }, cap: { enabled: 1, total: 3 } },
    { id: 'T113', title: '会话重命名后的看板回填', req: REQ.session, ws: 'shell', priority: 'normal', round: 1, session: 's88', time: '10:06', run: { duration: '14m', steps: 4 }, cap: { enabled: 3, total: 4 } },
    { id: 'T119', title: '100 卡下高亮与首帧耗时', req: REQ.stress, ws: 'test', priority: 'high', round: 1, session: 's95', time: '10:12', run: { duration: '27m', steps: 7 }, cap: { enabled: 3, total: 4 }, badges: ['queued'] },

    // 受阻
    { id: 'T109', title: '依赖回路与跨列路由', req: REQ.dependency, ws: 'proto', priority: 'normal', round: 1, session: 's104', time: '09:44', cap: { enabled: 0, total: 3 }, block: '等待依赖端口评审' },
    { id: 'T114', title: '多轮续派的材料表挂载', req: REQ.materials, ws: 'docs', priority: 'high', round: 2, session: 's114', time: '09:58', cap: { enabled: 2, total: 4 }, block: '材料表字段未定' },
    { id: 'T117', title: '关系索引缓存与失效策略', req: REQ.index, ws: 'commander', priority: 'normal', round: 1, session: null, time: '10:08', cap: { degraded: true, reason: 'capability probe failed', errorCode: 'E_CAP' }, block: '缓存失效策略未确认' },
    { id: 'T121', title: '派发确认里的工作区白名单', req: REQ.dispatch, ws: 'commander', priority: 'high', round: 1, session: 's88', time: '10:14', cap: { enabled: 1, total: 4 }, badges: ['pending'], block: '等待工作区白名单确认' },

    // 待验收
    { id: 'T110', title: '依赖线在深色下的对比度', req: REQ.dependency, ws: 'test', priority: 'low', round: 1, session: null, time: '10:18', cap: { enabled: 2, total: 3 } },
    { id: 'T115', title: '续派后轮次与时间线对齐', req: REQ.materials, ws: 'docs', priority: 'normal', round: 1, session: 's91', time: '10:22', cap: { enabled: 3, total: 4 } },
    { id: 'T116', title: '材料表空态与未校验标记', req: REQ.materials, ws: 'docs', priority: 'normal', round: 1, session: 's104', time: '10:26', cap: { enabled: 2, total: 3 }, badges: ['unread'] },
    { id: 'T118', title: '回收站任务的关系清理', req: REQ.trash, ws: 'commander', priority: 'normal', round: 1, session: 's77', time: '10:30', cap: { enabled: 3, total: 4 }, badges: ['unread'] },
    { id: 'T120', title: '身份信息的噪声预算与图例', req: REQ.stress, ws: 'test', priority: 'normal', round: 1, session: 's95', time: '10:34', cap: { enabled: 2, total: 4 }, badges: ['unread'] },
    { id: 'T122', title: '旧数据迁移后的归属补齐', req: REQ.dispatch, ws: 'shell', priority: 'high', round: 1, session: 's109', time: '10:38', cap: { enabled: 2, total: 5 } },

    // 已验收
    { id: 'T124', title: '任务卡状态色与列头对齐', req: null, ws: 'proto', priority: 'normal', round: 1, session: 's124', time: '10:42', cap: { enabled: 4, total: 4 } },
    { id: 'T125', title: '看板空列与加载骨架', req: null, ws: 'shell', priority: 'low', round: 1, session: null, time: '10:45', cap: { enabled: 3, total: 3 } },
    { id: 'T126', title: '拖动排序的落点虚线', req: null, ws: 'proto', priority: 'normal', round: 1, session: 's126', time: '10:48', cap: { enabled: 3, total: 4 } },
    { id: 'T127', title: '看板列宽拖拽持久化', req: null, ws: 'shell', priority: 'normal', round: 1, session: 's127', time: '10:52', cap: { enabled: 2, total: 4 } },
    { id: 'T128', title: '回收站批量恢复', req: REQ.archive, ws: 'commander', priority: 'normal', round: 1, session: 's128', time: '10:55', cap: { enabled: 3, total: 3 } },
    { id: 'T129', title: '归档任务的只读详情', req: REQ.archive, ws: 'docs', priority: 'low', round: 1, session: 's129', time: '10:58', cap: { enabled: 2, total: 3 } },
    { id: 'T130', title: '卡片操作条的键盘可达', req: null, ws: 'test', priority: 'normal', round: 1, session: 's130', time: '11:02', cap: { enabled: 3, total: 4 } },
    { id: 'T131', title: '关系图例的常驻取舍', req: null, ws: 'docs', priority: 'normal', round: 1, session: null, time: '11:05', cap: { enabled: 2, total: 4 } },
    { id: 'T132', title: '深色主题对比度走查', req: null, ws: 'test', priority: 'low', round: 1, session: 's132', time: '11:08', cap: { enabled: 2, total: 3 } },
    { id: 'T133', title: '卡内能力计数的降级展示', req: null, ws: 'shell', priority: 'normal', round: 1, session: 's133', time: '11:11', cap: { enabled: 2, total: 4 } },
    { id: 'T134', title: '运行时长与步数的窄列降级', req: null, ws: 'proto', priority: 'normal', round: 1, session: 's134', time: '11:14', cap: { enabled: 3, total: 4 } },
    { id: 'T135', title: '任务详情抽屉返回后的焦点', req: null, ws: 'commander', priority: 'normal', round: 1, session: 's135', time: '11:18', cap: { enabled: 2, total: 3 } },
    { id: 'T136', title: '看板与悬浮球计数一致性', req: null, ws: 'test', priority: 'normal', round: 1, session: 's136', time: '11:22', cap: { enabled: 3, total: 4 } },
  ]

  /** 任务所在列/状态：数据里不重复写 status，避免看板列与状态机字段两处漂移。 */
  const CURATED_STATUS = {
    T101: 'proposed', T102: 'proposed', T103: 'proposed', T107: 'proposed', T123: 'proposed',
    T104: 'running', T105: 'running', T106: 'running', T108: 'running', T111: 'running', T112: 'running', T113: 'running', T119: 'queued',
    T109: 'blocked', T114: 'blocked', T117: 'blocked', T121: 'blocked',
    T110: 'review', T115: 'review', T116: 'review', T118: 'review', T120: 'review', T122: 'review',
    T124: 'done', T125: 'done', T126: 'done', T127: 'done', T128: 'done', T129: 'done', T130: 'done',
    T131: 'done', T132: 'done', T133: 'done', T134: 'done', T135: 'done', T136: 'done',
  }

  const DEP_PAIRS = [
    ['T101', 'T102'],
    ['T102', 'T104'],
    ['T104', 'T110'],
    ['T105', 'T115'],
    ['T106', 'T116'],
    ['T107', 'T108'],
    ['T111', 'T112'],
    ['T114', 'T118'],
    ['T119', 'T120'],
    ['T121', 'T122'],
    ['T123', 'T127'],
  ]

  const STATUS_ACTION = {
    proposed: [['cancel', '取消任务', 'cancel']],
    running: [['open', '打开会话', 'open'], ['pause', '暂停会话', 'pause'], ['cancel', '取消任务', 'cancel']],
    queued: [['open', '打开会话', 'open'], ['pause', '暂停会话', 'pause'], ['cancel', '取消任务', 'cancel']],
    blocked: [['open', '打开会话', 'open'], ['cancel', '取消任务', 'cancel']],
    review: [['open', '打开会话', 'open'], ['accept', '验收通过', 'accept'], ['archive', '归档', 'archive']],
    done: [['open', '打开会话', 'open'], ['archive', '归档', 'archive']],
  }

  const ICON_PATHS = {
    session: '<path d="M2.2 2.5h7.6v5.2H6.2L3.5 9.8V7.7H2.2z"/><path d="M4 4.6h4M4 6.2h2.6"/>',
    clock: '<circle cx="6" cy="6" r="4.2"/><path d="M6 3.6V6l1.6 1"/>',
    open: '<path d="M5 2.6H2.6v6.8h6.8V7"/><path d="M7 2.4h2.6V5M9.4 2.6 5.6 6.4"/>',
    pause: '<path d="M4 2.8v6.4M8 2.8v6.4"/>',
    cancel: '<path d="m3 3 6 6M9 3 3 9"/>',
    accept: '<path d="m2.6 6.2 2.2 2.2 4.8-5"/>',
    archive: '<path d="M2.2 3.4h7.6v1.4H2.2zM2.8 4.8v4.4h6.4V4.8M4.8 6.6h2.4"/>',
    search: '<circle cx="5.2" cy="5.2" r="3.2"/><path d="m7.6 7.6 2.5 2.5"/>',
  }

  function icon(name, size = 11) {
    return `<svg width="${String(size)}" height="${String(size)}" viewBox="0 0 12 12" aria-hidden="true">${ICON_PATHS[name] ?? ''}</svg>`
  }

  /* A2 的三行图标：统一 14 viewBox、1.2 stroke、13px 实际尺寸。 */
  const LINE_ICONS = {
    tag: '<path d="M2.2 2.2h4.05c.36 0 .7.14.95.39l4.9 4.9c.52.52.52 1.36 0 1.88l-1.86 1.86a1.33 1.33 0 0 1-1.88 0l-4.9-4.9a1.33 1.33 0 0 1-.39-.95V2.2Z"/><circle cx="4.75" cy="4.75" r=".8"/>',
    folder: '<path d="M1.7 4.1c0-.67.54-1.21 1.21-1.21h2.25c.4 0 .78.2 1 .54l.58.8h4.35c.67 0 1.21.54 1.21 1.21v5.05c0 .67-.54 1.21-1.21 1.21H2.91c-.67 0-1.21-.54-1.21-1.21V4.1Z"/><path d="M1.9 5.55h10.2"/>',
    terminal: '<rect x="1.7" y="2.3" width="10.6" height="9.4" rx="1.8"/><path d="m4.1 5.25 1.55 1.55L4.1 8.35M6.75 8.95h2.9"/>',
  }

  function lineIcon(name, size = 13) {
    return `<svg class="line-icon" width="${String(size)}" height="${String(size)}" viewBox="0 0 14 14" aria-hidden="true">${LINE_ICONS[name] ?? ''}</svg>`
  }

  function esc(value) {
    return String(value).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')
  }

  function normalizeReq(value) {
    if (typeof value !== 'string') return ''
    return value.trim().replace(/\s+/gu, ' ')
  }

  /* ================================================================ 状态 */

  const app = {
    variant: VARIANT,
    theme: themeParam,
    tasks: [],
    cardEls: new Map(),
    depPairs: [],
    sessionCounts: new Map(),
    reqCounts: new Map(),
    workspaceCounts: new Map(),
    activeId: null,
    pinned: null,
    stress: false,
    dimStrong: dimParam,
    counts: { req: 0, session: 0, overlap: 0 },
  }

  let ready = false
  let lineFrame = 0
  let toastTimer = 0

  /* ================================================================ 造数 */

  function prepare(tasks) {
    const sessionCounts = new Map()
    const reqCounts = new Map()
    const workspaceCounts = new Map()
    for (const task of tasks) {
      if (task.session) sessionCounts.set(task.session, (sessionCounts.get(task.session) ?? 0) + 1)
      if (task.ws !== undefined) workspaceCounts.set(task.ws, (workspaceCounts.get(task.ws) ?? 0) + 1)
      const key = normalizeReq(task.req)
      if (key !== '') reqCounts.set(key, (reqCounts.get(key) ?? 0) + 1)
    }
    return { sessionCounts, reqCounts, workspaceCounts }
  }

  const STRESS_REQ = [
    '看板 0.3 · 身份与高亮',
    '看板 0.3 · 依赖连线',
    '会话共享口径',
    '多轮续派 · 材料表',
    '回收站与归档',
    '关系索引维护',
    '派发确认联调',
    '100 卡噪声压测',
    '深色对比度',
    '筛选与排序',
  ]

  const STRESS_TITLES = [
    '卡片身份行的单位与间距',
    '同需求高亮的边界条件',
    '同会话高亮的计数口径',
    '依赖线在滚动容器里的重算',
    '会话短 ID 的截断策略',
    '身份块在 180px 列的降级',
    '高亮叠加时的颜色顺序',
    '暗淡强度与可读性取舍',
    '需求名归一化与去重',
    '悬停卡片的键盘等价操作',
    '图例常驻还是仅悬停',
    '100 卡首帧与重绘成本',
    '工作区色板的对比度复核',
    '会话重命名后的回填',
    '关系摘要条的信息密度',
    '卡片操作与高亮的层级',
    '依赖连线的起止端口',
    '身份字段缺失时的占位',
    '待验收未读的弱提示',
    '运行步数的窄列降级',
    '能力降级与身份行的共存',
    '筛选状态下高亮是否保留',
    '跨列依赖的视觉跟随',
    '关系聚焦的退出路径',
  ]

  function buildStressTasks(count = 120) {
    const tasks = []
    for (let i = 0; i < count; i += 1) {
      const idx = i + 1
      const column = idx % 5
      const status = column === 0 ? 'proposed' : column === 1 ? 'running' : column === 2 ? 'blocked' : column === 3 ? 'review' : 'done'
      const sessionKey = `ss${String(i % 20)}`
      const task = {
        id: `S${String(idx).padStart(3, '0')}`,
        title: STRESS_TITLES[i % STRESS_TITLES.length],
        req: STRESS_REQ[i % 10],
        ws: ['commander', 'shell', 'proto', 'docs', 'test'][i % 5],
        priority: ['normal', 'high', 'low', 'urgent'][i % 4],
        round: (i % 3) + 1,
        session: sessionKey,
        time: `${String(9 + Math.floor(i / 20)).padStart(2, '0')}:${String((i * 7) % 60).padStart(2, '0')}`,
        cap: { enabled: (i % 4) + 1, total: 5 },
        status,
        column,
        badges: [],
        block: status === 'blocked' ? '等待上游确认' : null,
        run: status === 'running' ? { duration: `${String(5 + (i % 40))}m`, steps: 2 + (i % 9) } : null,
      }
      if (i % 17 === 0) task.badges.push('unread')
      if (i % 23 === 0) task.badges.push('pending')
      if (i % 29 === 0) task.badges.push('continue')
      tasks.push(task)
    }
    return tasks
  }

  function stressId(value) {
    return `S${String(value).padStart(3, '0')}`
  }

  /** 压测用依赖：跨两列向前的稳定边，避免 120 卡时出现同列回路。 */
  function buildStressDeps(count) {
    const pairs = []
    for (let i = 1; i + 7 <= count; i += 6) pairs.push([stressId(i), stressId(i + 7)])
    return pairs
  }

  function ensureStressSessions() {
    for (let i = 0; i < 20; i += 1) {
      const key = `ss${String(i)}`
      if (SESSIONS[key] === undefined) {
        SESSIONS[key] = {
          id: `sess_stress_${String(i).padStart(2, '0')}a91c`,
          short: `s${String(i).padStart(2, '0')}`,
          name: `压测会话 ${String(i + 1).padStart(2, '0')}`,
        }
      }
    }
  }

  function currentTasks() {
    if (app.stress) {
      ensureStressSessions()
      return buildStressTasks(120)
    }
    return CURATED.map(task => ({ ...task, status: task.status ?? CURATED_STATUS[task.id] ?? 'proposed' }))
  }

  /* ================================================================ 卡片模板 */

  function sessionData(task) {
    if (!task.session) return null
    return SESSIONS[task.session] ?? null
  }

  function sessionDisplay(task) {
    const session = sessionData(task)
    if (session === null) return { name: '未绑定会话', short: '', count: 0, unnamed: false, empty: true }
    const count = app.sessionCounts.get(task.session) ?? 0
    const unnamed = session.name === ''
    return {
      name: unnamed ? `#${session.short}` : session.name,
      short: session.short,
      id: session.id,
      count,
      unnamed,
      empty: false,
    }
  }

  function sessionTipAttrs(task) {
    return task.session ? ` data-tip="session" data-session="${esc(task.session)}"` : ' data-tip="none"'
  }

  function reqTipAttrs(task) {
    return task.req ? ` data-tip="req" data-req="${esc(task.req)}"` : ' data-tip="none"'
  }

  function sessionToken(task) {
    const display = sessionDisplay(task)
    if (display.empty) {
      return `<span class="session empty"><span class="session-name">未绑定会话</span></span>`
    }
    return `<span class="session${display.unnamed ? ' unnamed' : ''}"${sessionTipAttrs(task)}>${icon('session', 10)}<span class="session-name">${esc(display.name)}</span>${display.count > 1 ? `<em class="session-count">×${String(display.count)}</em>` : ''}</span>`
  }

  function reqToken(task) {
    return `<span class="req${task.req ? '' : ' empty'}"${reqTipAttrs(task)}><i class="req-mark"></i><span class="req-label">需求</span><span class="req-name">${esc(task.req ?? '未设需求')}</span></span>`
  }

  function wsData(task) {
    return WORKSPACES[task.ws] ?? { key: task.ws, name: task.ws ?? '未知工作区', tone: 0 }
  }

  function wsInline(task) {
    const ws = wsData(task)
    return `<span class="ws" title="工作区：${esc(ws.name)}" data-tone="${String(ws.tone)}"><i class="ws-dot"></i><span class="ws-name">${esc(ws.name)}</span></span>`
  }

  function wsChip(task) {
    const ws = wsData(task)
    return `<span class="ws-chip" title="工作区：${esc(ws.name)}" data-tone="${String(ws.tone)}"><i class="ws-dot"></i><span class="ws-name">${esc(ws.name)}</span></span>`
  }

  function badges(task) {
    const list = task.badges ?? []
    if (list.length === 0) return ''
    const labels = { unread: '未读', pending: '待确认', continue: '继续', queued: '排队中' }
    return `<div class="card-flags">${list.slice(0, 2).map(tone => `<span class="badge" data-tone="${tone}">${labels[tone] ?? tone}</span>`).join('')}${list.length > 2 ? `<span class="badge">+${String(list.length - 2)}</span>` : ''}</div>`
  }

  function priorityPill(task) {
    return `<span class="pill" data-priority="${task.priority}" title="优先级：${PRIORITY[task.priority]}">${PRIORITY[task.priority]}</span>`
  }

  function roundPill(task) {
    return `<span class="pill round" title="第 ${String(task.round)} 轮">第 ${String(task.round)} 轮</span>`
  }

  function capability(task) {
    const cap = task.cap
    if (cap === undefined) return ''
    if (cap.degraded === true) return `<span class="cap" data-degraded="true" title="能力解析失败：${esc(cap.reason ?? 'unknown')}">能力异常</span>`
    if (cap.noSelection === true) return `<span class="cap" title="未选择能力">未选能力</span>`
    return `<span class="cap" title="能力 ${String(cap.enabled)}/${String(cap.total)}">能力 ${String(cap.enabled)}/${String(cap.total)}</span>`
  }

  function footer(task) {
    const run = task.run ? `<span class="foot-run">${icon('clock', 9)}<span>${esc(task.run.duration)} · ${String(task.run.steps)} 步</span></span>` : ''
    const sep = run !== '' && task.time ? '<span class="foot-sep" data-when="true">·</span>' : ''
    const time = task.time ? `<span class="foot-time">${esc(task.time)}</span>` : ''
    return `<div class="card-foot"><span class="foot-left">${run}${sep}${time}</span>${capability(task)}</div>`
  }

  function actions(task) {
    const list = STATUS_ACTION[task.status] ?? STATUS_ACTION.proposed
    return `<div class="card-actions">${list.map(([action, label, glyph]) => `<button type="button" class="card-action" data-action="${action}" data-label="${esc(label)}" title="${esc(label)}" aria-label="${esc(label)}">${icon(glyph, 11)}</button>`).join('')}</div>`
  }

  function bodyA(task) {
    return `<div class="meta-context">${reqToken(task)}${wsInline(task)}</div>
      <div class="chips">${sessionToken(task)}${priorityPill(task)}${roundPill(task)}</div>`
  }

  function bodyA2(task) {
    const ws = wsData(task)
    const display = sessionDisplay(task)
    const count = task.session ? app.sessionCounts.get(task.session) ?? 0 : 0
    const priority = `<span class="identity-status" data-kind="priority" data-priority="${task.priority}" title="优先级：${PRIORITY[task.priority]}">${PRIORITY[task.priority]}</span>`
    const round = `<span class="identity-status" data-kind="round" title="第 ${String(task.round)} 轮">第 ${String(task.round)} 轮</span>`
    return `<div class="identity-rows">
      <div class="identity-row" data-kind="req"${reqTipAttrs(task)}>
        <span class="identity-icon" data-icon="req">${lineIcon('tag')}</span>
        <span class="identity-text${task.req ? '' : ' empty'}">${esc(task.req ?? '未设需求')}</span>
        ${priority}
      </div>
      <div class="identity-row" data-kind="workspace" data-tip="workspace" data-workspace="${esc(task.ws ?? '')}" title="工作区：${esc(ws.name)}">
        <span class="identity-icon" data-icon="workspace" data-tone="${String(ws.tone)}">${lineIcon('folder')}</span>
        <span class="identity-text">${esc(ws.name)}</span>
        <span class="identity-status" aria-hidden="true"></span>
      </div>
      <div class="identity-row" data-kind="session"${sessionTipAttrs(task)}>
        <span class="identity-icon" data-icon="session">${lineIcon('terminal')}</span>
        <span class="identity-text${display.empty ? ' empty' : ''}">${esc(display.empty ? '未绑定会话' : display.name)}${count > 1 ? `<em class="session-count">×${String(count)}</em>` : ''}</span>
        ${round}
      </div>
    </div>`
  }

  function bodyB(task) {
    return `<div class="req-eyebrow${task.req ? '' : ' empty'}"${reqTipAttrs(task)}><i class="req-mark"></i><span class="req-label">需求</span><span class="req-name">${esc(task.req ?? '未设需求')}</span></div>
      <div class="chips">${wsChip(task)}${priorityPill(task)}${roundPill(task)}</div>
      <div class="session-row"><span class="row-label">会话</span>${sessionToken(task)}</div>`
  }

  function bodyC(task) {
    const display = sessionDisplay(task)
    const sessionCell = display.empty
      ? `<div class="id-line session-cell"><span class="id-label">会话</span><span class="id-value empty">未绑定会话</span></div>`
      : `<div class="id-line session-cell"><span class="id-label">会话</span><span class="id-value">${sessionToken(task)}</span></div>`
    const reqCell = `<div class="id-line req-cell"${reqTipAttrs(task)}><span class="id-label">需求</span><span class="id-value${task.req ? '' : ' empty'}">${esc(task.req ?? '未设需求')}</span></div>`
    const ws = wsData(task)
    const wsCell = `<div class="id-line ws-cell"><span class="id-label">工作区</span><span class="id-value" data-tone="${String(ws.tone)}"><i class="ws-dot"></i><span class="ws-name">${esc(ws.name)}</span></span></div>`
    return `<div class="identity">${reqCell}${wsCell}${sessionCell}</div>
      <div class="chips">${priorityPill(task)}${roundPill(task)}</div>`
  }

  function cardHtml(task) {
    const body = app.variant === 'A' ? bodyA(task) : app.variant === 'A2' ? bodyA2(task) : app.variant === 'B' ? bodyB(task) : bodyC(task)
    const ws = wsData(task)
    const session = sessionData(task)
    const aria = [task.title, `需求：${task.req ?? '未设置'}`, `工作区：${ws.name}`, `会话：${session === null ? '未绑定' : (session.name === '' ? session.id : session.name)}`].join('；')
    return `<article class="card" data-task="${task.id}" data-status="${task.status ?? ''}" tabindex="0" role="button" aria-label="${esc(aria)}" data-dim="false" data-anchor="false" data-req-match="false" data-session-match="false" data-overlap="false">
      <div class="card-head"><div class="card-title">${esc(task.title)}</div>${badges(task)}</div>
      ${body}
      ${task.block ? `<div class="card-block">受阻：${esc(task.block)}</div>` : ''}
      ${footer(task)}
      ${actions(task)}
    </article>`
  }

  /* ================================================================ 渲染 */

  function render() {
    const tasks = currentTasks()
    const { sessionCounts, reqCounts, workspaceCounts } = prepare(tasks)
    app.tasks = tasks
    app.sessionCounts = sessionCounts
    app.reqCounts = reqCounts
    app.workspaceCounts = workspaceCounts
    app.depPairs = app.stress ? buildStressDeps(tasks.length) : DEP_PAIRS
    app.cardEls = new Map()

    const byColumn = new Map(COLUMNS.map(column => [column.id, []]))
    for (const task of tasks) {
      const column = columnOf(task)
      byColumn.get(column)?.push(task)
    }

    columnsEl.innerHTML = COLUMNS.map(column => {
      const list = byColumn.get(column.id) ?? []
      return `<section class="column" data-column="${column.id}" aria-label="${column.label}">
        <header class="column-head"><i class="column-dot"></i><span class="column-title">${column.label}</span><span class="column-count">${String(list.length)}</span></header>
        <div class="column-body" data-column="${column.id}">${list.map(cardHtml).join('')}</div>
      </section>`
    }).join('')

    filterCount.textContent = `显示 ${String(tasks.length)} / ${String(tasks.length)}`
    tabCount.textContent = String(tasks.length)

    for (const el of columnsEl.querySelectorAll('.card')) {
      const id = el.dataset.task
      app.cardEls.set(id, el)
      el.addEventListener('mouseenter', () => {
        if (app.pinned !== null) return
        setActive(id)
      })
      el.addEventListener('mouseleave', () => {
        if (app.pinned !== null) return
        if (app.activeId === id) setActive(null)
      })
      el.addEventListener('focus', () => {
        if (app.pinned !== null) return
        setActive(id)
      })
      el.addEventListener('blur', () => {
        if (app.pinned !== null) return
        if (app.activeId === id) setActive(null)
      })
      el.addEventListener('click', event => {
        if (event.target instanceof Element && event.target.closest('.card-action') !== null) return
        togglePin(id)
      })
    }

    for (const body of columnsEl.querySelectorAll('.column-body')) {
      body.addEventListener('scroll', scheduleLines, { passive: true })
    }

    root.dataset.variant = app.variant
    const tag = document.getElementById('variant-tag')
    if (tag !== null) tag.textContent = VARIANTS[app.variant].name

    if (app.pinned !== null && !app.cardEls.has(app.pinned)) {
      app.pinned = null
      app.activeId = null
    }
    applyActive()
    scheduleLines()
    syncDock()
  }

  function columnOf(task) {
    if (task.column !== undefined) return COLUMNS[task.column]?.id ?? 'proposed'
    if (task.status === 'queued' || task.status === 'running') return 'running'
    if (task.status === 'blocked') return 'blocked'
    if (task.status === 'review') return 'review'
    if (task.status === 'done') return 'done'
    return 'proposed'
  }

  function setActive(id) {
    if (app.activeId === id) return
    app.activeId = id
    applyActive()
  }

  function togglePin(id) {
    if (app.pinned === id) {
      app.pinned = null
      app.activeId = null
      toast('已解除固定')
    } else {
      app.pinned = id
      app.activeId = id
      toast('已固定当前卡 · Esc 或再次点击解除')
    }
    applyActive()
  }

  function clearFocus() {
    app.pinned = null
    app.activeId = null
    applyActive()
  }

  function applyActive() {
    const active = app.activeId === null ? null : app.tasks.find(task => task.id === app.activeId) ?? null
    let reqSet = new Set()
    let sessionSet = new Set()
    let reqOn = false
    let sessionOn = false
    if (active !== null) {
      const reqKey = normalizeReq(active.req)
      if (reqKey !== '') {
        const group = app.tasks.filter(task => normalizeReq(task.req) === reqKey)
        if (group.length > 1) {
          reqOn = true
          reqSet = new Set(group.map(task => task.id))
        }
      }
      if (active.session) {
        const group = app.tasks.filter(task => task.session === active.session)
        if (group.length > 1) {
          sessionOn = true
          sessionSet = new Set(group.map(task => task.id))
        }
      }
    }
    const anyOn = reqOn || sessionOn
    const overlap = new Set([...reqSet].filter(id => sessionSet.has(id)))
    app.counts = { req: reqSet.size, session: sessionSet.size, overlap: overlap.size }
    root.dataset.dim = app.dimStrong ? 'strong' : 'normal'

    for (const [id, el] of app.cardEls) {
      const isActive = id === active?.id
      const reqMatch = reqOn && reqSet.has(id)
      const sessionMatch = sessionOn && sessionSet.has(id)
      el.dataset.reqMatch = reqMatch ? 'true' : 'false'
      el.dataset.sessionMatch = sessionMatch ? 'true' : 'false'
      el.dataset.overlap = reqMatch && sessionMatch ? 'true' : 'false'
      el.dataset.anchor = isActive ? 'true' : 'false'
      el.dataset.dim = anyOn && !reqMatch && !sessionMatch ? 'true' : 'false'
      el.dataset.dimmedReason = el.dataset.dim === 'true' ? 'no-relation' : ''
    }

    renderRelationBar(active, reqOn, sessionOn, overlap.size)
    scheduleLines()
  }

  function renderRelationBar(active, reqOn, sessionOn, overlapCount) {
    if (active === null) {
      const v = VARIANTS[app.variant]
      relationBar.dataset.active = 'false'
      relationBar.innerHTML = `<span class="bar-kicker">关系图例</span>
        <span class="legend-item"><i class="legend-mark" data-kind="${v.reqMark}"></i>${v.reqLegend}</span>
        <span class="legend-item"><i class="legend-mark" data-kind="${v.sessionMark}"></i>${v.sessionLegend}</span>
        <span class="legend-item"><i class="legend-mark" data-kind="dep"></i>依赖：聚焦时卡间连线</span>
        <span class="bar-right">悬停或 Tab 聚焦任意卡片 · 点击固定 · Esc 退出</span>`
      return
    }
    relationBar.dataset.active = 'true'
    const session = sessionData(active)
    const pinned = app.pinned !== null
    const anchorTitle = `${active.id} · ${active.title}`
    const reqChip = reqOn
      ? `<span class="rel-chip" data-kind="req" title="同需求：${esc(active.req ?? '')}">需求 ×${String(app.counts.req)}</span>`
      : `<span class="rel-chip" data-kind="req" data-off="true" title="没有其他卡共享这个需求">需求 —</span>`
    const sessChip = sessionOn
      ? `<span class="rel-chip" data-kind="session" title="同会话：${esc(session?.name === '' ? session.id : session?.name ?? '')}">会话 ×${String(app.counts.session)}</span>`
      : `<span class="rel-chip" data-kind="session" data-off="true" title="没有其他卡共享这个会话">会话 —</span>`
    const overlapChip = overlapCount > 0
      ? `<span class="rel-chip" data-kind="overlap" title="同时命中同需求与同会话">叠加 ×${String(overlapCount)}</span>`
      : ''
    const close = pinned
      ? '<button type="button" class="bar-clear" id="bar-clear">解除固定</button>'
      : '<span class="bar-right">Esc 退出</span>'
    const offHint = reqOn || sessionOn ? '' : '<span class="bar-right" style="margin-left:0">这张卡没有同需求 / 同会话，仅依赖线仍可见</span>'
    relationBar.innerHTML = `<span class="bar-kicker">聚焦</span>
      <span class="bar-anchor" title="${esc(anchorTitle)}">${esc(active.title)}</span>
      <span class="bar-sep"></span>
      ${reqChip}${sessChip}${overlapChip}
      ${offHint}
      ${close}`
    const clearButton = document.getElementById('bar-clear')
    if (clearButton !== null) clearButton.addEventListener('click', clearFocus)
  }

  /* ================================================================ 依赖线 */

  function scheduleLines() {
    if (lineFrame !== 0) return
    lineFrame = requestAnimationFrame(() => {
      lineFrame = 0
      drawLines()
    })
  }

  function visibleInColumn(el, wrapRect) {
    const rect = el.getBoundingClientRect()
    const body = el.closest('.column-body')
    if (body === null) return false
    const bodyRect = body.getBoundingClientRect()
    return rect.bottom > Math.max(bodyRect.top, wrapRect.top) && rect.top < Math.min(bodyRect.bottom, wrapRect.bottom)
  }

  /** 与生产一致：只画当前锚点的依赖闭包；静止态不画线。 */
  function dependencyClosure(activeId) {
    const adjacency = new Map()
    for (const [from, to] of app.depPairs) {
      if (!adjacency.has(from)) adjacency.set(from, [])
      if (!adjacency.has(to)) adjacency.set(to, [])
      adjacency.get(from).push(to)
      adjacency.get(to).push(from)
    }
    const seen = new Set([activeId])
    const queue = [activeId]
    for (let head = 0; head < queue.length; head += 1) {
      for (const next of adjacency.get(queue[head]) ?? []) {
        if (seen.has(next)) continue
        seen.add(next)
        queue.push(next)
      }
    }
    return seen
  }

  function drawLines() {
    if (!ready) return
    const wrapRect = columnsWrap.getBoundingClientRect()
    const width = columnsWrap.clientWidth
    const height = columnsWrap.clientHeight
    if (width === 0 || height === 0) return
    depsSvg.setAttribute('viewBox', `0 0 ${String(width)} ${String(height)}`)
    depsSvg.setAttribute('width', String(width))
    depsSvg.setAttribute('height', String(height))
    const active = app.activeId
    const defs = '<defs><marker id="dep-arrow" viewBox="0 0 8 8" refX="6.6" refY="4" markerWidth="5" markerHeight="5" orient="auto"><path d="M1 1.2 6.6 4 1 6.8" fill="none" stroke="var(--dep)" stroke-width="1.1" stroke-linecap="round" stroke-linejoin="round"/></marker></defs>'
    if (active === null) {
      depsSvg.innerHTML = defs
      return
    }
    const closure = dependencyClosure(active)
    const paths = []
    for (const [fromId, toId] of app.depPairs) {
      if (!closure.has(fromId) || !closure.has(toId)) continue
      const fromEl = app.cardEls.get(fromId)
      const toEl = app.cardEls.get(toId)
      if (fromEl === undefined || toEl === undefined) continue
      if (!visibleInColumn(fromEl, wrapRect) || !visibleInColumn(toEl, wrapRect)) continue
      const a = fromEl.getBoundingClientRect()
      const b = toEl.getBoundingClientRect()
      // 与生产 dependencyEdgePath 同口径：同列走上下边中点，跨列走左右边中点。
      const from = { left: a.left - wrapRect.left, right: a.right - wrapRect.left, top: a.top - wrapRect.top, bottom: a.bottom - wrapRect.top }
      const to = { left: b.left - wrapRect.left, right: b.right - wrapRect.left, top: b.top - wrapRect.top, bottom: b.bottom - wrapRect.top }
      const fromMidX = (from.left + from.right) / 2
      const fromMidY = (from.top + from.bottom) / 2
      const toMidX = (to.left + to.right) / 2
      const toMidY = (to.top + to.bottom) / 2
      const sameColumn = Math.min(from.right, to.right) > Math.max(from.left, to.left)
      let path
      if (sameColumn) {
        const downward = toMidY >= fromMidY
        const sx = fromMidX
        const tx = toMidX
        const sy = downward ? from.bottom : from.top
        const ty = downward ? to.top : to.bottom
        const control = Math.max(10, Math.abs(ty - sy) * 0.42) * (downward ? 1 : -1)
        path = `M ${sx.toFixed(1)} ${sy.toFixed(1)} C ${sx.toFixed(1)} ${(sy + control).toFixed(1)}, ${tx.toFixed(1)} ${(ty - control).toFixed(1)}, ${tx.toFixed(1)} ${ty.toFixed(1)}`
      } else {
        const rightward = toMidX >= fromMidX
        const sx = rightward ? from.right : from.left
        const tx = rightward ? to.left : to.right
        const sy = fromMidY
        const ty = toMidY
        const control = Math.max(30, Math.abs(tx - sx) * 0.42) * (rightward ? 1 : -1)
        path = `M ${sx.toFixed(1)} ${sy.toFixed(1)} C ${(sx + control).toFixed(1)} ${sy.toFixed(1)}, ${(tx - control).toFixed(1)} ${ty.toFixed(1)}, ${tx.toFixed(1)} ${ty.toFixed(1)}`
      }
      paths.push(`<path class="dep-line" data-hot="true" d="${path}" marker-end="url(#dep-arrow)"/>`)
    }
    depsSvg.innerHTML = `${defs}${paths.join('')}`
  }

  /* ================================================================ 悬停提示 */

  let tipTarget = null

  document.addEventListener('mouseover', event => {
    if (!(event.target instanceof Element)) return
    const target = event.target.closest('[data-tip="session"], [data-tip="req"], [data-tip="workspace"]')
    if (!(target instanceof HTMLElement)) return
    if (tipTarget === target) return
    tipTarget = target
    showTip(target)
  })

  document.addEventListener('mouseout', event => {
    if (!(event.target instanceof Element)) return
    const target = event.target.closest('[data-tip="session"], [data-tip="req"], [data-tip="workspace"]')
    if (!(target instanceof HTMLElement)) return
    if (event.relatedTarget instanceof Node && target.contains(event.relatedTarget)) return
    if (tipTarget === target) {
      tipTarget = null
      hideTip()
    }
  })

  function showTip(target) {
    const kind = target.dataset.tip
    let kicker = ''
    let name = ''
    let code = ''
    let meta = ''
    let swatch = ''
    if (kind === 'session') {
      const key = target.dataset.session ?? ''
      const session = SESSIONS[key]
      const count = app.sessionCounts.get(key) ?? 0
      kicker = '工作会话'
      name = session === undefined ? '未知会话' : (session.name === '' ? '未命名会话' : session.name)
      code = session?.id ?? key
      meta = count > 1 ? `同会话 ${String(count)} 张卡 · 悬停卡片可高亮这一组` : '只有这 1 张卡绑定该会话'
      swatch = 'session'
      tipEl.style.removeProperty('--tip-color')
    } else if (kind === 'workspace') {
      const key = target.dataset.workspace ?? ''
      const ws = WORKSPACES[key]
      const count = app.workspaceCounts.get(key) ?? 0
      kicker = '工作区'
      name = ws?.name ?? key
      code = ''
      meta = `看板内 ${String(count)} 张卡`
      swatch = 'workspace'
      tipEl.style.setProperty('--tip-color', ws === undefined ? 'var(--muted)' : `var(--ws-${String(ws.tone)}-fg)`)
    } else {
      const value = target.dataset.req ?? ''
      const count = app.reqCounts.get(normalizeReq(value)) ?? 0
      kicker = '需求'
      name = value
      code = ''
      meta = count > 1 ? `同需求 ${String(count)} 张卡 · 悬停卡片可高亮这一组` : '只有这 1 张卡属于该需求'
      swatch = 'req'
      tipEl.style.removeProperty('--tip-color')
    }
    tipEl.innerHTML = `<span class="tip-head"><i class="tip-swatch"></i><span class="tip-kicker">${kicker}</span></span><span class="tip-name"></span>${code === '' ? '' : '<code class="tip-code"></code>'}<span class="tip-meta"></span>`
    tipEl.dataset.kind = swatch
    tipEl.querySelector('.tip-name').textContent = name
    const codeEl = tipEl.querySelector('.tip-code')
    if (codeEl !== null) codeEl.textContent = code
    tipEl.querySelector('.tip-meta').textContent = meta
    tipEl.hidden = false
    const rect = target.getBoundingClientRect()
    const tipRect = tipEl.getBoundingClientRect()
    let left = rect.left + rect.width / 2 - tipRect.width / 2
    left = Math.max(8, Math.min(left, window.innerWidth - tipRect.width - 8))
    let top = rect.top - tipRect.height - 8
    if (top < 8) top = rect.bottom + 8
    tipEl.style.left = `${Math.round(left)}px`
    tipEl.style.top = `${Math.round(top)}px`
  }

  function hideTip() {
    tipEl.hidden = true
    tipEl.innerHTML = ''
  }

  function toast(message) {
    toastEl.textContent = message
    toastEl.hidden = false
    window.clearTimeout(toastTimer)
    toastTimer = window.setTimeout(() => { toastEl.hidden = true }, 1800)
  }

  /* ================================================================ 交互 */

  document.addEventListener('click', event => {
    if (!(event.target instanceof Element)) return
    const actionButton = event.target.closest('.card-action')
    if (actionButton instanceof HTMLElement) {
      event.stopPropagation()
      toast(`原型：${actionButton.dataset.label ?? '操作'}未接生产`)
      return
    }
    const stateButton = event.target.closest('[data-state]')
    if (stateButton instanceof HTMLElement) {
      applyState(stateButton.dataset.state ?? 'rest')
      return
    }
    const variantButton = event.target.closest('button[data-variant]')
    if (variantButton instanceof HTMLElement) {
      setVariant(variantButton.dataset.variant ?? 'A')
      return
    }
    const clearButton = event.target.closest('#bar-clear')
    if (clearButton !== null) {
      clearFocus()
      return
    }
    if (event.target.closest('.card') === null && event.target.closest('.relation-bar') === null && event.target.closest('.dock') === null) {
      if (app.pinned !== null) clearFocus()
    }
  })

  document.addEventListener('keydown', event => {
    if (event.key === 'Escape') {
      if (app.pinned !== null || app.activeId !== null) {
        event.preventDefault()
        clearFocus()
      }
    }
  })

  document.getElementById('theme-toggle')?.addEventListener('click', () => {
    app.theme = app.theme === 'dark' ? 'light' : 'dark'
    document.documentElement.dataset.theme = app.theme
    const button = document.getElementById('theme-toggle')
    if (button !== null) button.textContent = app.theme === 'dark' ? '浅色' : '深色'
  })

  window.addEventListener('resize', scheduleLines)
  if (typeof document.fonts !== 'undefined' && typeof document.fonts.ready?.then === 'function') {
    document.fonts.ready.then(() => { if (ready) scheduleLines() }).catch(() => {})
  }

  function applyState(name) {
    app.dimStrong = name === 'dim'
    if (name === 'rest') {
      app.stress = false
      app.pinned = null
      app.activeId = null
    } else if (name === 'req') {
      app.stress = false
      app.pinned = 'T101'
      app.activeId = 'T101'
    } else if (name === 'session') {
      app.stress = false
      app.pinned = 'T118'
      app.activeId = 'T118'
    } else if (name === 'overlap') {
      app.stress = false
      app.pinned = 'T104'
      app.activeId = 'T104'
    } else if (name === 'dim') {
      app.stress = false
      app.pinned = 'T104'
      app.activeId = 'T104'
    } else if (name === 'stress') {
      app.stress = true
      app.pinned = null
      app.activeId = null
    } else if (name === 'stress-focus') {
      app.stress = true
      app.pinned = 'S017'
      app.activeId = 'S017'
    }
    render()
    syncDock()
    scrollBoardTop()
  }

  function setVariant(next) {
    if (!['A', 'A2', 'B', 'C'].includes(next)) return
    app.variant = next
    render()
    syncDock()
  }

  function syncDock() {
    if (dock === null) return
    for (const button of dock.querySelectorAll('[data-variant]')) {
      button.dataset.active = button.dataset.variant === app.variant ? 'true' : 'false'
    }
    const activeState = app.stress ? (app.pinned === 'S017' ? 'stress-focus' : 'stress') : app.dimStrong ? 'dim' : app.pinned === 'T101' ? 'req' : app.pinned === 'T118' ? 'session' : app.pinned === 'T104' ? (app.dimStrong ? 'dim' : 'overlap') : 'rest'
    for (const button of dock.querySelectorAll('[data-state]')) {
      button.dataset.active = button.dataset.state === activeState ? 'true' : 'false'
    }
  }

  function scrollBoardTop() {
    for (const body of columnsEl.querySelectorAll('.column-body')) body.scrollTop = 0
  }

  /* ================================================================ 启动 */

  function initialActive() {
    if (focusParam !== null) return focusParam
    if (stateParam === 'req') return 'T101'
    if (stateParam === 'session') return 'T118'
    if (stateParam === 'overlap' || stateParam === 'dim') return 'T104'
    if (stateParam === 'stress-focus') return 'S017'
    return null
  }

  function boot() {
    app.stress = stateParam === 'stress' || stateParam === 'stress-focus' || params.get('n') === '120'
    app.dimStrong = dimParam || stateParam === 'dim'
    app.activeId = initialActive()
    app.pinned = app.activeId
    render()
    const themeButton = document.getElementById('theme-toggle')
    if (themeButton !== null) themeButton.textContent = app.theme === 'dark' ? '浅色' : '深色'
    requestAnimationFrame(() => {
      requestAnimationFrame(() => {
        ready = true
        drawLines()
        window.__ready = true
      })
    })
  }

  boot()
})()
